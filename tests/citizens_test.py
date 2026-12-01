#!/usr/bin/env python3
"""mapaditer 국민/생애주기 시뮬레이션(citizens.js) 검증 스크립트.

브라우저/Node 없이 QuickJS로 citizens.js와 island_base.html의 <script>를 실제로 실행해
  - 이주민 생성(성별 비율·가문·출신지·스폰 지점)
  - 생존 인구 500명 상한
  - 연도 경과(나이·거주·성장·취업·은퇴·계급)
  - 결혼·이혼·출생(IQ/건강 유전 공식)·병사·노화 사망
  - 13~20세 성정체성/성적 취향 변화
  - 500명 규모 렌더링(뷰포트 컬링)과 UI 패널 연결
을 확인한다.

실행:  python3 tests/citizens_test.py
필요:  pip install quickjs
"""
import json
import pathlib
import re
import sys
import time

try:
    import quickjs
except ImportError:  # pragma: no cover
    sys.exit("quickjs가 필요합니다: pip install quickjs")

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
STUB = (HERE / "dom_stub.js").read_text(encoding="utf-8")
CITIZENS = (ROOT / "citizens.js").read_text(encoding="utf-8")

FAILS, PASSES = [], []


def check(name, cond, detail=""):
    if cond:
        PASSES.append(name)
        print(f"  PASS  {name}")
    else:
        FAILS.append((name, detail))
        print(f"  FAIL  {name}  {detail}")


def page_script(path):
    text = path.read_text(encoding="utf-8")
    blocks = re.findall(r"<script(?:\s[^>]*)?>(.*?)</script>", text, re.S)
    return text, max(blocks, key=len)


class Sim:
    """citizens.js만 올린 컨텍스트(맵/DOM 없이 순수 로직)."""

    def __init__(self, seed=1234, width=500, height=500, land=0):
        self.ctx = quickjs.Context()
        self.ctx.eval(STUB)
        self.ctx.eval(CITIZENS)
        self.ctx.eval(f"globalThis.__LAND = {land};")
        self.ctx.eval(
            "globalThis.S = window.CitizenSim.create({width:%d,height:%d,tile:32,"
            "passable:()=>true,tileAt:()=>__LAND,seed:%d});" % (width, height, seed)
        )

    def js(self, code):
        return self.ctx.eval(code)

    def get(self, expr):
        return json.loads(self.ctx.eval("JSON.stringify(" + expr + ")"))


class Engine:
    """island_base.html 전체(스텁 DOM + citizens.js + 게임 엔진)를 올린 컨텍스트."""

    def __init__(self):
        self.ctx = quickjs.Context()
        self.ctx.eval(STUB)
        self.ctx.eval(CITIZENS)
        self.text, body = page_script(ROOT / "island_base.html")
        self.ctx.eval(body)

    def js(self, code):
        return self.ctx.eval(code)

    def get(self, expr):
        return json.loads(self.ctx.eval("JSON.stringify(" + expr + ")"))


def test_rules():
    print("== 1. 규칙 상수·유전 공식 ==")
    s = Sim(seed=1)
    check("MAX_POPULATION = 500", s.get("window.CitizenSim.MAX_POPULATION") == 500)
    check("ID는 16진수 일련번호(0x0001)", s.get("window.CitizenSim.idHex(1)") == "0x0001")
    check("ID 접두 0x·4자리 유지(0x1A4F)", s.get("window.CitizenSim.idHex(0x1A4F)") == "0x1A4F")

    sex = s.get("window.CitizenSim.SEX_WEIGHT")
    check("성별 가중치 남49:여50:무성1", sex == [["male", 49], ["female", 50], ["none", 1]], str(sex))
    jobs = s.get("window.CitizenSim.JOB_CODES")
    need = {"G&L", "F&L", "HT&R&D", "M&E", "A&E", "H&E", "E&A", "C&I", "C&S", "S&U", "REL"}
    check("패들렛 직업 분류 11종 존재", need.issubset(set(jobs)), str(jobs))
    check("기초자치단체 지역 64곳", s.get("window.CitizenSim.DISTRICTS.length") == 64)

    # IQ = 부모평균 + 어머니 +5 + (-10~+10), 50~180 클램프
    check("IQ: (100,120) + 어머니 보정5 - 10 = 105", s.js("window.CitizenSim.inheritIQ(100,120,-10)") == 105)
    check("IQ: (100,120) + 어머니 보정5 + 0 = 115", s.js("window.CitizenSim.inheritIQ(100,120,0)") == 115)
    check("IQ: (100,120) + 어머니 보정5 + 10 = 125", s.js("window.CitizenSim.inheritIQ(100,120,10)") == 125)
    check("IQ 상한 180 클램프", s.js("window.CitizenSim.inheritIQ(175,175,10)") == 180)
    check("IQ 하한 50 클램프", s.js("window.CitizenSim.inheritIQ(50,50,-10)") == 50)
    check("IQ 난수는 ±10으로 제한", s.js("window.CitizenSim.inheritIQ(100,100,99)") == 115)

    # 건강 = 조부모 평균 + (-10~+10)
    check("건강: 조부모 평균 80 + 0 = 80", s.js("window.CitizenSim.inheritHealth([80,80],[40,40],0)") == 80)
    check("건강: 조부모 없으면 부모 평균 사용", s.js("window.CitizenSim.inheritHealth([],[60,80],0)") == 70)
    check("건강 상한 100 클램프", s.js("window.CitizenSim.inheritHealth([100],[100],10)") == 100)
    check("건강 0~100 범위", s.js("window.CitizenSim.inheritHealth([5],[5],-10)") == 0)


def test_immigrants():
    print("== 2. 이주민 생성 ==")
    s = Sim(seed=7)
    r = s.get("S.addImmigrants(1)")
    check("+1명 → 1명 생성", r["added"] == 1 and r["alive"] == 1, str(r))
    first = s.get("S.citizens[0]")
    check("첫 국민 ID는 0x0001", first["id"] == "0x0001", first["id"])
    check("가문은 '지역 성씨' 형식", re.fullmatch(r"[가-힣]{2,5}(구|시) [가-힣]", first["clan"]) is not None, first["clan"])
    check("이주 기록(연대기) 생성", any(e["type"] == "이주" for e in first["chron"]))

    s.js("S.addImmigrants(499)")
    check("총 500명", s.get("S.aliveCount") == 500)
    adult = s.get("""(()=>{const a=S.citizens.filter(c=>c.age>=20);const j=a.filter(c=>c.job);
      return {adults:a.length, withJob:j.length, students:a.filter(c=>c.student).length,
              badPolitics:j.filter(c=>!c.politics).length, badWealth:j.filter(c=>!(c.wealth>0)).length}})()""")
    check("성인에게 자산·정치성향·직업 부여(성인기 이후)",
          adult["withJob"] > 0 and adult["badPolitics"] == 0 and adult["badWealth"] == 0, str(adult))
    ids = s.get("S.aliveArr.map(c=>c.id)")
    check("ID 중복 없음", len(ids) == len(set(ids)))
    check("ID가 16진 4자리 형식", all(re.fullmatch(r"0x[0-9A-F]{4,}", i) for i in ids))

    sexc = s.get("(()=>{const o={male:0,female:0,none:0};for(const c of S.aliveArr)o[c.sex]++;return o})()")
    check("성비 남49:여50:무성1 (500명 표본 ±6%)",
          abs(sexc["male"] / 500 - .49) < .06 and abs(sexc["female"] / 500 - .50) < .06 and 0 <= sexc["none"] <= 8,
          str(sexc))

    dup = s.get("S.citizens.filter(c=>/_\\d\\d$/.test(c.clan)).map(c=>c.clan)")
    check("같은 가문 중복 시 _01 접미사", len(dup) > 0 and all(re.search(r"_\d\d$", d) for d in dup), str(dup[:3]))

    bad_pos = s.get("S.aliveArr.filter(c=>!isFinite(c.x)||!isFinite(c.y)).length")
    check("모든 이주민이 유한한 좌표를 가짐", bad_pos == 0, str(bad_pos))
    origins = s.get("Array.from(new Set(S.aliveArr.map(c=>c.origin))).length")
    check("출신지가 여러 지역으로 분포", origins >= 2, str(origins))


def test_spawn_rules():
    print("== 3. 스폰 지점(부두·항구·공항·도로) ==")
    ctx = quickjs.Context()
    ctx.eval(STUB)
    ctx.eval(CITIZENS)
    ctx.eval("""
      const W=64, H=64;
      const g=new Uint8Array(W*H); // 전부 육지(0)
      g[10*W+10]=5;  // 항구
      g[10*W+30]=51; // 부두
      g[10*W+50]=6;  // 공항
      for(let x=20;x<30;x++) g[40*W+x]=8; // 도로
      globalThis.__map={W,H,g};
      globalThis.S2=window.CitizenSim.create({width:W,height:H,tile:32,
        passable:(x,y)=>true,
        tileAt:(x,y)=>{const tx=Math.floor(x/32),ty=Math.floor(y/32);
          return (tx<0||ty<0||tx>=W||ty>=H)?-1:g[ty*W+tx]},seed:3});
      S2.addImmigrants(200);
      const codes={};
      for(const c of S2.aliveArr){const tx=Math.floor(c.x/32),ty=Math.floor(c.y/32);const code=g[ty*W+tx];codes[code]=(codes[code]||0)+1}
      globalThis.__codes=codes;
    """)
    codes = {str(k): v for k, v in json.loads(ctx.eval("JSON.stringify(globalThis.__codes)")).items()}
    check("시설(항구5·부두51·공항6) 타일에서 스폰", int(codes.get("5", 0)) + int(codes.get("51", 0)) + int(codes.get("6", 0)) > 0, str(codes))
    check("도로(8) 타일에서도 스폰", int(codes.get("8", 0)) > 0, str(codes))
    check("통행 불가 타일(-1)에서는 스폰하지 않음", "-1" not in codes, str(codes))


def test_cap():
    print("== 4. 생존 인구 500명 상한 ==")
    s = Sim(seed=99)
    r = s.get("S.addImmigrants(600)")
    check("600명 요청 → 500명만 수용", r["added"] == 500 and r["blocked"] == 100, str(r))
    r2 = s.get("S.addImmigrants(10)")
    check("상한 도달 후 추가 이주 차단", r2["added"] == 0 and r2["alive"] == 500, str(r2))
    r3 = s.get("S.addImmigrants(-5)")
    check("음수 요청은 무시", r3["added"] == 0)
    s.js("S.setAutoImmigration(true)")
    over = s.get("""(()=>{let over=0;for(let i=0;i<80;i++){const r=S.advanceYear();if(r.alive>500)over++}return {over,alive:S.aliveCount}})()""")
    check("자동 이주·출산을 80년 굴려도 500명 초과 없음", over["over"] == 0 and over["alive"] <= 500, str(over))


def test_year_cycle():
    print("== 5. 1년 경과·성장 단계 ==")
    s = Sim(seed=5)
    s.js("""
      globalThis.T = S.makeCitizen({age:13, x:100, y:100});
      globalThis.A = S.makeCitizen({age:19, x:200, y:200});
      S.refreshCounts();
    """)
    s.js("S.advanceYear()")
    check("나이 +1", s.js("T.age") == 14)
    check("거주 연수 +1", s.js("T.residenceYears") == 1)
    check("연도 +1", s.js("S.year") == 1)
    yrs = s.get("(()=>{const a=T.age,b=A.age;for(let i=0;i<10;i++)S.advanceYear();return {teen:T.age,adult:A.age,teenJob:!!T.job,adultJob:A.job}})()")
    check("13세 → 24세로 성장", yrs["teen"] == 24, str(yrs))
    check("성인(20세)이 되면 취업", yrs["teenJob"] is True and yrs["adultJob"] is not None, str(yrs))

    s2 = Sim(seed=6)
    s2.js("globalThis.B = S.makeCitizen({age:63, x:100, y:100}); S.refreshCounts(); S.advanceYear(); S.advanceYear();")
    check("65세 은퇴 처리", s2.get("({retired:B.retired, job:B.job})")["retired"] is True, s2.get("JSON.stringify({retired:B.retired,job:B.job})"))
    check("은퇴자는 세금 기록을 더 쌓지 않음", s2.js("B.job") is None)


def test_identity():
    print("== 6. 13~20세 성정체성·성적 취향 변화 ==")
    s = Sim(seed=21)
    s.js("""
      globalThis.teenTotal=0;
      for(let i=0;i<1200;i++) S.makeCitizen({age:13, x:100+ (i%20)*32, y:100+(Math.floor(i/20)%20)*32});
      S.refreshCounts();
      for(let y=0;y<8;y++) S.advanceYear();
    """)
    trans = s.get("S.citizens.filter(c=>c.trans).length")
    changed = s.get("S.citizens.filter(c=>c.orientation!=='hetero').length")
    bad = s.get("S.citizens.filter(c=>c.trans && c.gender===c.sex).length")
    check("트랜스젠더 전환 발생", trans > 0, str(trans))
    check("전환자는 정체성이 출생 성별과 다름", bad == 0, str(bad))
    check("성적 취향 변화(동성애·양성애·무성애) 발생", changed > 0, str(changed))
    chron = s.get("S.citizens.filter(c=>c.trans)[0].chron.map(e=>e.type)")
    check("변화가 연대기에 기록됨", "정체성" in chron, str(chron))
    check("변화 통계 집계", s.get("S.stats.transitioned") >= trans, str(s.get("S.stats.transitioned")))


def test_marriage_divorce():
    print("== 7. 결혼·이혼 ==")
    s = Sim(seed=31)
    s.js("S.addImmigrants(400); S.setAutoImmigration(true); for(let i=0;i<25;i++) S.advanceYear();")
    pairs = s.get("S.couples().map(([a,b])=>[a.id,b.id,a.age,b.age,a.gender,b.gender,a.orientation,b.orientation,a.spouse,b.spouse])")
    check("결혼 커플 발생", len(pairs) > 0, str(len(pairs)))
    ok_pair = s.get("""S.couples().every(([a,b])=>{
      const ma=a.marriage, mb=b.marriage;
      if(!ma||!mb) return false;
      if(Math.abs(ma.age-mb.age)>15) return false;
      if(window.CitizenSim.isKin(a,b,S.byId)) return false;
      return window.CitizenSim.acceptedBy(ma.orientation,ma.gender,mb.gender)
          && window.CitizenSim.acceptedBy(mb.orientation,mb.gender,ma.gender);
    })""")
    check("모든 부부가 결혼 시점 기준 성별/취향 궁합·근친 아님·나이차 15 이내", ok_pair is True)
    kin = s.get("S.couples().filter(([a,b])=>window.CitizenSim.isKin(a,b,S.byId)).length")
    check("근친 결혼 없음", kin == 0, str(kin))
    mutual = s.get("S.couples().every(([a,b])=>a.spouse===b.id&&b.spouse===a.id)")
    check("배우자 관계 상호 참조", mutual is True)
    minor = s.get("S.couples().filter(([a,b])=>a.age<18||b.age<18).length")
    check("미성년 결혼 없음", minor == 0, str(minor))

    s.js("for(let i=0;i<60;i++) S.advanceYear();")
    div = s.get("S.stats.divorced")
    check("이혼 발생", div > 0, str(div))
    inv = s.get("""(()=>{
      const bad=[];
      for(const c of S.citizens){
        if(c.spouseStatus==='divorced'&&c.spouse) bad.push(c.id);
        if(c.spouse){const p=S.byId[c.spouse]; if(!p||p.spouse!==c.id) bad.push(c.id);}
      }
      return {bad:bad.slice(0,5),n:bad.length};
    })()""")
    check("이혼 후 배우자 참조 정리", inv["n"] == 0, str(inv))
    wid = s.get("S.citizens.filter(c=>c.spouseStatus==='widowed'&&c.spouse).length")
    check("사별 상태는 배우자 참조를 비움", wid == 0, str(wid))


def test_birth_inherit():
    print("== 8. 출생·가계·유전 공식 ==")
    s = Sim(seed=41)
    s.js("""
      globalThis.F = S.makeCitizen({age:30, x:320, y:320, sex:'male', iq:120, health:90, clan:'해운대구 김'});
      globalThis.M = S.makeCitizen({age:28, x:330, y:320, sex:'female', iq:100, health:70});
      F.spouse=M.id; M.spouse=F.id; F.spouseStatus=M.spouseStatus='married';
      globalThis.K = [];
      for(let i=0;i<40;i++){ const c=S.bear(F,M); if(c) K.push(c); }
    """)
    n = s.js("K.length")
    check("결혼 커플에서 자녀 생성", n > 0, str(n))
    first = s.get("(()=>{const c=K[0];return {age:c.age,clan:c.clan,origin:c.origin,parents:c.parents,fatherClan:F.clan,fatherOrigin:F.origin,iq:c.iq,health:c.health}})()")
    check("자녀 0세", first["age"] == 0)
    check("가문은 아버지 가문 계승", first["clan"] == first["fatherClan"], str(first["clan"]))
    check("출신지는 부모 거주지 계승", first["origin"] == first["fatherOrigin"], str(first["origin"]))
    check("부모-자녀 가계 연결", len(first["parents"]) == 2)
    check("부모 자녀 목록에도 등록", s.js("F.children.length") == n and s.js("M.children.length") == n)

    iqs = s.get("K.map(c=>c.iq)")
    lo, hi = (120 + 100) / 2 + 5 - 10, (120 + 100) / 2 + 5 + 10
    check("자녀 IQ가 공식 범위(부모평균+5±10) 안", all(lo <= v <= hi for v in iqs), str(iqs[:8]))
    hls = s.get("K.map(c=>c.health)")
    check("자녀 건강이 부모 평균±10 안 (조부모 없음)", all(70 <= v <= 90 for v in hls), str(hls[:8]))
    ch = s.get("K[0].chron.map(e=>e.type)")
    check("출생이 연대기에 기록", "출생" in ch, str(ch))

    # IQ 상한 클램프: 부모가 모두 175면 180
    s.js("F.iq=175; M.iq=175;")
    iqs2 = s.get("(()=>{const out=[];for(let i=0;i<20;i++){const c=S.bear(F,M);if(c)out.push(c.iq)}return out})()")
    check("지능 상한 180 클램프", all(v <= 180 for v in iqs2) and max(iqs2) == 180, str(iqs2[:8]))


def test_death():
    print("== 9. 병사·노화 사망 ==")
    s = Sim(seed=51)
    s.js("S.addImmigrants(500); S.setAutoImmigration(true); for(let i=0;i<120;i++) S.advanceYear();")
    st = s.get("S.summary()")
    check("병사 사망 발생", st["stats"]["illnessDeath"] > 0, str(st["stats"]))
    check("노화 사망 발생", st["stats"]["oldAgeDeath"] > 0, str(st["stats"]))
    dead = s.get("""(()=>{const d=S.citizens.filter(c=>!c.alive);
      return {n:d.length, noYear:d.filter(c=>c.deathYear==null).length,
              noCause:d.filter(c=>!c.deathCause).length, over:d.filter(c=>c.age>window.CitizenSim.AGE_CAP).length,
              causes:Array.from(new Set(d.map(c=>c.deathCause)))}})()""")
    check("사망자 모두 사망 연도·원인 기록", dead["noYear"] == 0 and dead["noCause"] == 0, str(dead))
    check("사망 원인은 병사/노화 두 가지", set(dead["causes"]).issubset({"병사", "노화"}), str(dead["causes"]))
    check("고령 상한(100세) 초과 사망 없음", dead["over"] == 0, str(dead["over"]))
    deaths = s.get("S.citizens.filter(c=>!c.alive && c.lastSpouse).length")
    check("배우자가 있던 사망자는 사별 관계 기록", deaths > 0, str(deaths))
    chron = s.get("S.citizens.filter(c=>!c.alive)[0].chron.slice(-1)[0].text")
    check("사망이 연대기에 남음", ("사망" in chron) or ("병사" in chron), chron)


def test_class():
    print("== 10. 사회 계급·직업 ==")
    s = Sim(seed=61)
    s.js("S.addImmigrants(500); S.setAutoImmigration(true); for(let i=0;i<40;i++) S.advanceYear();")
    st = s.get("(()=>{const o={};for(const c of S.aliveArr)o[c.subclass]=(o[c.subclass]||0)+1;return o})()")
    check("인민(보통/고등)이 생성됨", st.get("보통인민", 0) + st.get("고등인민", 0) > 0, str(st))
    check("시민(5년 미만·제한 그룹)도 존재", st.get("시민", 0) > 0, str(st))

    wrong = s.get("""(()=>{const bad=[];
      for(const c of S.aliveArr){
        if(c.age>=18 && c.residenceYears>=5 && c.citizenship && c.taxYears>=5 && !c.criminal
           && !(c.job&&c.job.code==='S&U') && c.status==='citizen') bad.push(c.id);
        if(c.job&&c.job.code==='S&U'&&c.status!=='citizen') bad.push('S&U:'+c.id);
        if(c.criminal&&c.status==='commoner') bad.push('crim:'+c.id);
        if(c.age<18&&c.status!=='minor') bad.push('minor:'+c.id);
      }
      return bad.slice(0,6)})()""")
    check("계급 판정 규칙 위반 없음", wrong == [], str(wrong))
    upper = s.get("S.aliveArr.filter(c=>c.status==='upper').length")
    upper_ok = s.get("S.aliveArr.filter(c=>c.status==='upper').every(c=>(c.job&&c.job.tier===1&&c.job.code==='G&L')||c.wealth>=300000)")
    check("고위층은 1급 공무원 또는 메가 재력가", upper_ok is True, str(upper))
    iq = s.get("S.aliveArr.filter(c=>c.job).map(c=>c.iq)")
    hi_iq_high = s.get("S.aliveArr.filter(c=>c.job&&c.iq>=130).every(c=>c.job.tier<=2)")
    check("IQ가 높으면 높은 티어(1~2급) 배치", hi_iq_high is True, str(len(iq)))
    tiers = s.get("(()=>{const o={};for(const c of S.aliveArr)if(c.job)o[c.job.tier]=(o[c.job.tier]||0)+1;return o})()")
    check("직업 티어 1~5급 모두 분포", set(tiers.keys()).issubset({"1", "2", "3", "4", "5"}) and len(tiers) >= 3, str(tiers))


def test_performance():
    print("== 11. 500명 규모 성능 ==")
    s = Sim(seed=71)
    t0 = time.time()
    s.js("S.addImmigrants(500); S.setAutoImmigration(true); for(let i=0;i<150;i++) S.advanceYear();")
    dt = time.time() - t0
    st = s.get("S.summary()")
    check(f"500명 150년 시뮬레이션 {dt:.2f}s (< 20s)", dt < 20.0, f"{dt:.2f}s")
    check("150년 뒤에도 생존 인구 유지", st["alive"] > 300, str(st["alive"]))
    check("연대기 로그가 상한 내로 유지(3000)", s.get("S.log.length") <= 3000, str(s.get("S.log.length")))


def test_engine():
    print("== 12. island_base.html 엔진 통합 ==")
    t0 = time.time()
    e = Engine()
    check(f"엔진 로드(국민 시뮬 포함) {time.time()-t0:.2f}s", True)
    check("WorldGame.citizens() 연결", e.js("!!window.WorldGame.citizens()") is True)
    check("초기 인구 0명", e.js("window.WorldGame.citizenSummary().alive") == 0)
    r = e.get("window.WorldGame.addCitizens(10)")
    check("WorldGame.addCitizens(10) 동작", r["added"] == 10 and r["alive"] == 10, str(r))
    e.js("window.WorldGame.advanceYear()")
    check("WorldGame.advanceYear() → 1년차", e.js("window.WorldGame.citizenSummary().year") == 1)
    rows = e.get("window.WorldGame.citizenList({limit:5})")
    check("citizenList() 반환", rows["total"] == 10 and len(rows["rows"]) == 5, str(rows["total"]))
    det = e.get("window.WorldGame.citizenDetail(window.WorldGame.citizenList({limit:1}).rows[0].id)")
    check("citizenDetail() 상세 반환", det["id"].startswith("0x") and "iq" in det and "status" in det, str(det.get("id")))

    # 지도 위 렌더링: 뷰포트 안 국민만 그린다
    e.js("window.WorldGame.addCitizens(490)")
    vis = e.get("""(()=>{
      const sim=window.WorldGame.citizens();
      const all=sim.aliveCount;
      const drawn=window.CitizenRenderer.draw(ctx,sim,view,0);
      const tiny=window.CitizenRenderer.draw(ctx,sim,{x:0,y:0,w:64,h:64,zoom:1},0);
      return {all,drawn,tiny};
    })()""")
    check("뷰포트 렌더링은 전체 인원보다 적게 그림", vis["drawn"] <= vis["all"] and vis["tiny"] <= vis["drawn"], str(vis))
    err = e.js("(()=>{try{render(0);render(1000);return 'ok'}catch(x){return 'ERR '+x.message}})()")
    check("500명 상태에서 render() 예외 없음", err == "ok", str(err))
    stats = e.get("window.WorldGame.citizenSummary()")
    check("500명 상한 유지", stats["alive"] == 500 and stats["cap"] == 500, str(stats["alive"]))

    # UI 패널
    ui = e.get("(()=>{try{window.CitizenUI.refresh();return {list:document.getElementById('civList').innerHTML.length, pop:document.getElementById('civPop').textContent, cap:document.getElementById('civCap').textContent}}catch(x){return {err:x.message}}})()")
    check("UI 패널 갱신(500명 목록)", "err" not in ui and ui["list"] > 0 and ui["pop"] == 500, str(ui))
    check("상한 도달 안내 표시", "상한" in (ui.get("cap") or ""), str(ui.get("cap")))
    sel = e.get("""(()=>{const id=window.WorldGame.citizenList({limit:1}).rows[0].id;window.CitizenUI.select(id);
      const d=document.getElementById('civDetail');
      return {hidden:d.hidden,html:d.innerHTML.slice(0,2500),marker:window.CitizenRenderer.selectedId}})()""")
    check("국민 선택 시 상세 패널 표시", sel["hidden"] is False and ("IQ" in sel["html"]) and ("연대기" in sel["html"]), str(sel["html"][:120]))
    check("선택 표식 렌더러에 전달", sel["marker"] == e.get("window.WorldGame.citizenList({limit:1}).rows[0].id"))

    # 클릭 → findAt
    hit = e.get("""(()=>{const sim=window.WorldGame.citizens();const c=sim.aliveArr[0];
      const found=sim.findAt(c.x,c.y+8,20);return found?found.id:null})()""")
    check("맵 클릭 좌표로 국민 찾기(findAt)", hit is not None and hit.startswith("0x"), str(hit))

    # 지도 재로드 시 국민도 새로 시작 (100×100 전부 육지)
    zeros = ",".join(["0"] * 10000)
    e.js("window.WorldGame.loadMap('<canvas width=\"100\" height=\"100\"></canvas>"
         "<script>const gridData=new Uint8Array([%s]);<\\/script>','t.html')" % zeros)
    check("새 지도 로드 시 국민 초기화", e.js("window.WorldGame.citizenSummary().alive") == 0)
    e.js("window.WorldGame.addCitizens(3)")
    check("새 지도에서도 이주민 생성", e.js("window.WorldGame.citizenSummary().alive") == 3)


def test_markup():
    print("== 13. HTML 마크업·링크 ==")
    text = (ROOT / "island_base.html").read_text(encoding="utf-8")
    need = ["civPanel", "civPop", "civYear", "civStats", "civList", "civDetail", "civLog",
            "civAdd", "civAuto", "civNext", "civPlay", "civSpeed", "civReset", "civToggle",
            "civSearch", "civFilter", "civCap", "civBtn"]
    missing = [i for i in need if ('id="%s"' % i) not in text]
    check("국민 패널 요소 ID 모두 존재", not missing, str(missing))
    check("citizens.js를 먼저 불러옴", '<script src="citizens.js"></script>' in text and
          text.index('<script src="citizens.js"></script>') < text.index("const CONFIG"))
    idx = (ROOT / "index.html").read_text(encoding="utf-8")
    check("index.html에 게임 엔진 버튼", 'href="island_base.html"' in idx and "게임 엔진" in idx)
    check("index.html 기존 버튼 유지", "edit.html" in idx and "ctlist.html" in idx)


def main():
    test_rules()
    test_immigrants()
    test_spawn_rules()
    test_cap()
    test_year_cycle()
    test_identity()
    test_marriage_divorce()
    test_birth_inherit()
    test_death()
    test_class()
    test_performance()
    test_engine()
    test_markup()
    print()
    print(f"통과 {len(PASSES)} / 실패 {len(FAILS)}")
    for n, d in FAILS:
        print("  -", n, d)
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
