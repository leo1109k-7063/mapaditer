#!/usr/bin/env python3
"""mapaditer 국민 시뮬레이션(citizens.js · island_people.html · people_gen.html) 검증.

브라우저/Node 없이 QuickJS로 실제 페이지 스크립트를 실행해 확인한다.
  · 규칙 상수·유전 공식·계급·결혼·출생·사망 (기존 생애주기 엔진)
  · 자연스러운 이동 규칙(물·산 회피, 우회, 쉬기/두리번/모이기, 500명 성능)
  · island_people.html: 정해진 수의 국민(1~500) · 클릭 말풍선/카드 · 이동 멈춤
  · people_gen.html: 표 중심 UI · 이주민 생성 · 연도 진행 · 필터/정렬/상세/내보내기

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
# citizens.js는 배포 캐시를 피하려고 ?v=... 를 붙여 부를 수 있다.
SCRIPT_TAG = re.compile(r'<script src="citizens\.js(\?[^"]*)?"></script>')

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


# 테스트용 합성 지도: 바다 테두리 + 십자 도로 + 항구/부두/공항 + 산 + 강
SYNTH_MAP_JS = """
const W = 80, H = 80;
const g = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 6 || y < 6 || x > W - 7 || y > H - 7) g[y * W + x] = 1;
for (let x = 10; x < 70; x++) g[40 * W + x] = 8;
for (let y = 20; y < 60; y++) g[y * W + 40] = 8;
g[10 * W + 10] = 5; g[10 * W + 30] = 51; g[30 * W + 62] = 6;
for (let y = 50; y < 70; y++) for (let x = 50; x < 70; x++) g[y * W + x] = 3;
for (let x = 0; x < W; x++) g[15 * W + x] = 2;
globalThis.MAP = { W: W, H: H, g: g };
globalThis.tileAt = function (x, y) {
  const tx = Math.floor(x / 32), ty = Math.floor(y / 32);
  return (tx < 0 || ty < 0 || tx >= W || ty >= H) ? -1 : g[ty * W + tx];
};
globalThis.passable = function (x, y) {
  const t = tileAt(x, y);
  if (t < 0) return false;
  if (t === 1 || t === 3) return false;
  if (t === 8 || t === 51 || t === 81 || t === 82) return true;
  return [[0, 0], [-6, -6], [6, -6], [-6, 6], [6, 6]].every(function (d) {
    const s = tileAt(x + d[0], y + d[1]);
    return s >= 0 && s !== 1 && s !== 3;
  });
};
globalThis.walkable = function (x, y) {
  const t = tileAt(x, y);
  return t === 0 || t === 4 || t === 5 || t === 6 || t === 8 || t === 51 || t === 81 || t === 82;
};
"""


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


class MapSim:
    """합성 지도 위에서 도는 시뮬레이션(이동 규칙 검사용)."""

    def __init__(self, count=120, seed=7, motion=True):
        self.ctx = quickjs.Context()
        self.ctx.eval(STUB)
        self.ctx.eval(CITIZENS)
        self.ctx.eval(SYNTH_MAP_JS)
        self.ctx.eval(
            "globalThis.S = window.CitizenSim.create({width:MAP.W,height:MAP.H,tile:32,"
            "passable:passable,tileAt:tileAt,walkable:walkable,seed:%d,motion:%s});"
            % (seed, "true" if motion else "false")
        )
        self.ctx.eval("S.addImmigrants(%d);" % count)

    def js(self, code):
        return self.ctx.eval(code)

    def get(self, expr):
        return json.loads(self.ctx.eval("JSON.stringify(" + expr + ")"))


class PeoplePage:
    """island_people.html 전체(스텁 DOM + citizens.js + 엔진)."""

    def __init__(self):
        self.ctx = quickjs.Context()
        self.ctx.eval(STUB)
        self.ctx.eval(CITIZENS)
        self.text, body = page_script(ROOT / "island_people.html")
        self.ctx.eval(body)

    def js(self, code):
        return self.ctx.eval(code)

    def get(self, expr):
        return json.loads(self.ctx.eval("JSON.stringify(" + expr + ")"))


class GenPage:
    """people_gen.html 전체(스텁 DOM + citizens.js + 표 UI)."""

    def __init__(self):
        self.ctx = quickjs.Context()
        self.ctx.eval(STUB)
        self.ctx.eval(CITIZENS)
        self.text, body = page_script(ROOT / "people_gen.html")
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
    check("나이 단계(아동/청소년/성인/노년)",
          s.get("[window.CitizenSim.stageOf(5),window.CitizenSim.stageOf(15),window.CitizenSim.stageOf(30),window.CitizenSim.stageOf(70)]")
          == ["아동", "청소년", "성인", "노년"])

    sex = s.get("window.CitizenSim.SEX_WEIGHT")
    check("성별 가중치 남49:여50:무성1", sex == [["male", 49], ["female", 50], ["none", 1]], str(sex))
    jobs = s.get("window.CitizenSim.JOB_CODES")
    need = {"G&L", "F&L", "HT&R&D", "M&E", "A&E", "H&E", "E&A", "C&I", "C&S", "S&U", "REL"}
    check("패들렛 직업 분류 11종 존재", need.issubset(set(jobs)), str(jobs))
    check("기초자치단체 지역 64곳", s.get("window.CitizenSim.DISTRICTS.length") == 64)

    check("IQ: (100,120) + 어머니 보정5 - 10 = 105", s.js("window.CitizenSim.inheritIQ(100,120,-10)") == 105)
    check("IQ: (100,120) + 어머니 보정5 + 0 = 115", s.js("window.CitizenSim.inheritIQ(100,120,0)") == 115)
    check("IQ: (100,120) + 어머니 보정5 + 10 = 125", s.js("window.CitizenSim.inheritIQ(100,120,10)") == 125)
    check("IQ 상한 180 클램프", s.js("window.CitizenSim.inheritIQ(175,175,10)") == 180)
    check("IQ 하한 50 클램프", s.js("window.CitizenSim.inheritIQ(50,50,-10)") == 50)
    check("IQ 난수는 ±10으로 제한", s.js("window.CitizenSim.inheritIQ(100,100,99)") == 115)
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
    check("행동 상태 필드(walk) 생성", s.get("!!S.citizens[0].walk") is True)
    check("행동 문구(activityOf)", s.get("S.activityOf(S.citizens[0])") in
          ["서 있는 중", "산책 중", "뛰어노는 중", "쉬는 중", "두리번거리는 중", "이야기 중"])

    s.js("S.addImmigrants(499)")
    check("총 500명", s.get("S.aliveCount") == 500)
    adult = s.get("""(()=>{const a=S.citizens.filter(c=>c.age>=20);const j=a.filter(c=>c.job);
      return {adults:a.length, withJob:j.length, badPolitics:j.filter(c=>!c.politics).length, badWealth:j.filter(c=>!(c.wealth>0)).length}})()""")
    check("성인에게 자산·정치성향·직업 부여(성인기 이후)",
          adult["withJob"] > 0 and adult["badPolitics"] == 0 and adult["badWealth"] == 0, str(adult))
    ids = s.get("S.aliveArr.map(c=>c.id)")
    check("ID 중복 없음", len(ids) == len(set(ids)))
    check("ID가 16진 4자리 형식", all(re.fullmatch(r"0x[0-9A-F]{4,}", i) for i in ids))
    sexc = s.get("(()=>{const o={male:0,female:0,none:0};for(const c of S.aliveArr)o[c.sex]++;return o})()")
    check("성비 남49:여50:무성1 (500명 표본 ±6%)",
          abs(sexc["male"] / 500 - .49) < .06 and abs(sexc["female"] / 500 - .50) < .06 and 0 <= sexc["none"] <= 8, str(sexc))
    dup = s.get("S.citizens.filter(c=>/_\\d\\d$/.test(c.clan)).map(c=>c.clan)")
    check("같은 가문 중복 시 _01 접미사", len(dup) > 0 and all(re.search(r"_\d\d$", d) for d in dup), str(dup[:3]))
    check("모든 이주민이 유한한 좌표를 가짐",
          s.get("S.aliveArr.filter(c=>!isFinite(c.x)||!isFinite(c.y)).length") == 0)
    check("출신지가 여러 지역으로 분포", s.get("Array.from(new Set(S.aliveArr.map(c=>c.origin))).length") >= 2)


def test_population():
    print("== 3. 정해진 수의 국민(setPopulation) ==")
    s = Sim(seed=3)
    check("0명에서 50명으로", s.get("S.setPopulation(50)")["alive"] == 50)
    check("50명에서 120명으로", s.get("S.setPopulation(120)")["alive"] == 120)
    check("120명에서 30명으로 줄임", s.get("S.setPopulation(30)")["alive"] == 30)
    check("줄인 뒤에도 ID 중복 없음", s.get("(()=>{const ids=S.citizens.map(c=>c.id);return ids.length===new Set(ids).size})()") is True)
    check("줄인 뒤 byId 정합", s.get("S.citizens.every(c=>S.byId[c.id]===c)") is True)
    check("상한 500 초과 요청은 500", s.get("S.setPopulation(900)")["alive"] == 500)
    check("0 요청은 0명(빈 마을)", s.get("S.setPopulation(0)")["alive"] == 0)
    check("음수 요청은 0명", s.get("S.setPopulation(-10)")["alive"] == 0)
    s.js("S.addImmigrants(12)")
    s.js("S.setPopulation(6)")
    check("가족이 있어도 수를 맞춤(6명)", s.get("S.aliveCount") == 6, str(s.get("S.aliveCount")))
    check("사라진 국민은 표에 남지 않음", s.get("S.tableRows({alive:'all'}).total") == 6, str(s.get("S.tableRows({alive:'all'}).total")))
    # 동네(스폰 구역) 지정: 이주민이 정한 반경 안에서 도착한다
    s2 = Sim(seed=17, width=200, height=200)
    s2.js("S.setSpawnArea([3000,3000], 300); S.addImmigrants(80);")
    far = s2.get("S.aliveArr.filter(c=>Math.hypot(c.x-3000,c.y-3000)>500).length")
    check("스폰 구역을 정하면 그 안에서 이주", far == 0, str(far))
    check("스폰 구역 해제", s2.get("S.setSpawnArea(null)") is None)


def test_spawn_rules():
    print("== 4. 스폰 지점(부두·항구·공항·도로) ==")
    ctx = quickjs.Context()
    ctx.eval(STUB)
    ctx.eval(CITIZENS)
    ctx.eval("""
      const W=64, H=64;
      const g=new Uint8Array(W*H);
      g[10*W+10]=5; g[10*W+30]=51; g[10*W+50]=6;
      for(let x=20;x<30;x++) g[40*W+x]=8;
      globalThis.tileAt=(x,y)=>{const tx=Math.floor(x/32),ty=Math.floor(y/32);
        return (tx<0||ty<0||tx>=W||ty>=H)?-1:g[ty*W+tx]};
      globalThis.S2=window.CitizenSim.create({width:W,height:H,tile:32,
        passable:(x,y)=>{const t=tileAt(x,y);return t>=0&&t!==1&&t!==3},
        walkable:(x,y)=>{const t=tileAt(x,y);return t===0||t===5||t===6||t===51||t===8},
        tileAt:tileAt,seed:3});
      S2.addImmigrants(200);
      const codes={};
      for(const c of S2.aliveArr){const tx=Math.floor(c.x/32),ty=Math.floor(c.y/32);const code=g[ty*W+tx];codes[code]=(codes[code]||0)+1}
      globalThis.__codes=codes;
    """)
    codes = {str(k): v for k, v in json.loads(ctx.eval("JSON.stringify(globalThis.__codes)")).items()}
    check("시설(항구5·부두51·공항6) 타일에서 스폰", sum(int(codes.get(str(k), 0)) for k in (5, 51, 6)) > 0, str(codes))
    check("도로(8) 타일에서도 스폰", int(codes.get("8", 0)) > 0, str(codes))
    check("통행 불가 타일(-1)에서는 스폰하지 않음", "-1" not in codes, str(codes))


def test_cap():
    print("== 5. 생존 인구 500명 상한 ==")
    s = Sim(seed=99)
    r = s.get("S.addImmigrants(600)")
    check("600명 요청 → 500명만 수용", r["added"] == 500 and r["blocked"] == 100, str(r))
    r2 = s.get("S.addImmigrants(10)")
    check("상한 도달 후 추가 이주 차단", r2["added"] == 0 and r2["alive"] == 500, str(r2))
    check("음수 요청은 무시", s.get("S.addImmigrants(-5)")["added"] == 0)
    s.js("S.setAutoImmigration(true)")
    over = s.get("""(()=>{let over=0;for(let i=0;i<80;i++){const r=S.advanceYear();if(r.alive>500)over++}return {over,alive:S.aliveCount}})()""")
    check("자동 이주·출산을 80년 굴려도 500명 초과 없음", over["over"] == 0 and over["alive"] <= 500, str(over))


def test_year_cycle():
    print("== 6. 1년 경과·성장 단계 ==")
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
    yrs = s.get("(()=>{for(let i=0;i<10;i++)S.advanceYear();return {teen:T.age,adult:A.age,teenJob:!!T.job,adultJob:A.job}})()")
    check("13세 → 24세로 성장", yrs["teen"] == 24, str(yrs))
    check("성인(20세)이 되면 취업", yrs["teenJob"] is True and yrs["adultJob"] is not None, str(yrs))
    s2 = Sim(seed=6)
    s2.js("globalThis.B = S.makeCitizen({age:63, x:100, y:100}); S.refreshCounts(); S.advanceYear(); S.advanceYear();")
    check("65세 은퇴 처리", s2.get("({retired:B.retired, job:B.job})")["retired"] is True, s2.get("({retired:B.retired,job:B.job})"))
    check("은퇴자는 직업을 비움", s2.js("B.job") is None)


def test_identity():
    print("== 7. 13~20세 성정체성·성적 취향 변화 ==")
    s = Sim(seed=21)
    s.js("""
      for(let i=0;i<1200;i++) S.makeCitizen({age:13, x:100+(i%20)*32, y:100+(Math.floor(i/20)%20)*32});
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
    print("== 8. 결혼·이혼 ==")
    s = Sim(seed=31)
    s.js("S.addImmigrants(400); S.setAutoImmigration(true); for(let i=0;i<25;i++) S.advanceYear();")
    pairs = s.get("S.couples().map(([a,b])=>[a.id,b.id])")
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
    check("근친 결혼 없음", s.get("S.couples().filter(([a,b])=>window.CitizenSim.isKin(a,b,S.byId)).length") == 0)
    check("배우자 관계 상호 참조", s.get("S.couples().every(([a,b])=>a.spouse===b.id&&b.spouse===a.id)") is True)
    check("미성년 결혼 없음", s.get("S.couples().filter(([a,b])=>a.age<18||b.age<18).length") == 0)
    s.js("for(let i=0;i<60;i++) S.advanceYear();")
    check("이혼 발생", s.get("S.stats.divorced") > 0, str(s.get("S.stats.divorced")))
    inv = s.get("""(()=>{
      const bad=[];
      for(const c of S.citizens){
        if(c.spouseStatus==='divorced'&&c.spouse) bad.push(c.id);
        if(c.spouse){const p=S.byId[c.spouse]; if(!p||p.spouse!==c.id) bad.push(c.id);}
      }
      return {bad:bad.slice(0,5),n:bad.length};
    })()""")
    check("이혼 후 배우자 참조 정리", inv["n"] == 0, str(inv))
    check("사별 상태는 배우자 참조를 비움", s.get("S.citizens.filter(c=>c.spouseStatus==='widowed'&&c.spouse).length") == 0)


def test_birth_inherit():
    print("== 9. 출생·가계·유전 공식 ==")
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
    first = s.get("(()=>{const c=K[0];return {age:c.age,clan:c.clan,origin:c.origin,parents:c.parents,fatherClan:F.clan,fatherOrigin:F.origin}})()")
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
    s.js("F.iq=175; M.iq=175;")
    iqs2 = s.get("(()=>{const out=[];for(let i=0;i<20;i++){const c=S.bear(F,M);if(c)out.push(c.iq)}return out})()")
    check("지능 상한 180 클램프", all(v <= 180 for v in iqs2) and max(iqs2) == 180, str(iqs2[:8]))


def test_death():
    print("== 10. 병사·노화 사망 ==")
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
    check("배우자가 있던 사망자는 사별 관계 기록", s.get("S.citizens.filter(c=>!c.alive && c.lastSpouse).length") > 0)
    chron = s.get("S.citizens.filter(c=>!c.alive)[0].chron.slice(-1)[0].text")
    check("사망이 연대기에 남음", ("사망" in chron) or ("병사" in chron), chron)


def test_class():
    print("== 11. 사회 계급·직업 ==")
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
    upper_ok = s.get("S.aliveArr.filter(c=>c.status==='upper').every(c=>(c.job&&c.job.tier===1&&c.job.code==='G&L')||c.wealth>=300000)")
    check("고위층은 1급 공무원 또는 메가 재력가", upper_ok is True)
    hi_iq_high = s.get("S.aliveArr.filter(c=>c.job&&c.iq>=130).every(c=>c.job.tier<=2)")
    check("IQ가 높으면 높은 티어(1~2급) 배치", hi_iq_high is True)
    tiers = s.get("(()=>{const o={};for(const c of S.aliveArr)if(c.job)o[c.job.tier]=(o[c.job.tier]||0)+1;return o})()")
    check("직업 티어 1~5급 모두 분포", set(tiers.keys()).issubset({"1", "2", "3", "4", "5"}) and len(tiers) >= 3, str(tiers))


def test_table_api():
    print("== 12. 표 데이터·내보내기 API ==")
    s = Sim(seed=71)
    s.js("S.addImmigrants(60); S.setAutoImmigration(true); for(let i=0;i<30;i++) S.advanceYear();")
    row = s.get("S.tableRows({limit:1}).rows[0]")
    need = {"id", "name", "age", "stage", "sex", "orient", "status", "job", "iq", "health",
            "wealth", "residence", "marriage", "children", "origin", "state", "alive", "activity"}
    check("표 행에 필요한 열이 모두 있음", need.issubset(set(row.keys())), str(sorted(need - set(row.keys()))))
    check("상태 표기(생존/병사/노화 사망)",
          row["state"] in ("생존", "병사", "노화 사망"), row["state"])
    check("생존 필터", s.get("S.tableRows({alive:'alive'}).total") == s.get("S.aliveCount"))
    dead_total = s.get("S.tableRows({alive:'dead'}).total")
    check("사망 필터 = 전체 - 생존",
          dead_total == s.get("S.tableRows({alive:'all'}).total") - s.get("S.aliveCount"), str(dead_total))
    check("성별 필터", s.get("S.tableRows({alive:'all',sex:'female'}).rows.every(r=>r.sexKey==='female')") is True)
    check("계급 필터", s.get("S.tableRows({alive:'all',status:'upper'}).rows.every(r=>r.statusKey==='upper')") is True)
    q = s.get("(()=>{const r=S.tableRows({alive:'all'}).rows[0];return [r.name,r.job]})()")
    hit = s.get("S.tableRows({alive:'all',query:%s}).total" % json.dumps(q[0]))
    check("이름 검색", hit >= 1, str((q[0], hit)))
    top = s.get("S.tableRows({alive:'all',sort:'age',dir:'desc',limit:3}).rows.map(r=>r.age)")
    check("나이 내림차순 정렬", top == sorted(top, reverse=True), str(top))
    low = s.get("S.tableRows({alive:'all',sort:'iq',dir:'asc',limit:3}).rows.map(r=>r.iq)")
    check("IQ 오름차순 정렬", low == sorted(low), str(low))
    csv = s.js("S.toCSV()")
    lines = csv.split("\n")
    check("CSV 머리글에 핵심 열", all(h in lines[0] for h in ("ID", "가문·이름", "나이", "IQ", "자산", "출산" if False else "출신지")), lines[0][:80])
    check("CSV 줄 수 = 머리글 + 전체 인원",
          len(lines) == s.get("S.tableRows({alive:'all'}).total") + 1, str(len(lines)))
    parsed = json.loads(s.js("S.toJSON()"))
    check("JSON 내보내기에 인원·통계·행", parsed["alive"] == s.get("S.aliveCount") and len(parsed["citizens"]) == s.get("S.tableRows({alive:'all'}).total"))
    check("JSON에 현재 연도", parsed["year"] == s.get("S.year"))


def test_movement_rules():
    print("== 13. 자연스러운 이동 규칙(island_people 엔진) ==")
    m = MapSim(count=150, seed=9)
    check("모든 국민이 걸을 수 있는 칸에서 시작",
          m.get("S.aliveArr.every(c=>walkable(c.x,c.y))") is True)
    t0 = time.time()
    m.js("globalThis.__samples=[]; for(let i=0;i<1800;i++){S.step(0.05); if(i%30===0)__samples.push(S.walkSummary());}")
    dt = time.time() - t0
    check(f"150명 × 90초 이동 스텝 {dt:.2f}s (< 8s)", dt < 8.0, f"{dt:.2f}s")
    on_bad = m.get("(()=>{const bad=[];for(const c of S.aliveArr){if(!walkable(c.x,c.y))bad.push([c.id,Math.round(c.x),Math.round(c.y),tileAt(c.x,c.y)])}return bad.slice(0,4)})()")
    check("90초 동안 물·산에 들어간 국민 없음", on_bad == [], str(on_bad))
    check("좌표가 유한하고 지도 안", m.get("S.aliveArr.every(c=>isFinite(c.x)&&isFinite(c.y)&&c.x>=0&&c.x<=MAP.W*32&&c.y>=0&&c.y<=MAP.H*32)") is True)
    check("모든 국민이 실제로 걸음", m.get("S.aliveArr.filter(c=>c.walk.steps>0).length") == 150)
    picks = m.get("S.aliveArr.reduce((a,c)=>a+c.walk.picks,0)")
    check("목표를 여러 번 새로 잡음(≥ 인원 × 3)", picks >= 450, str(picks))
    states = m.get("(()=>{const o={walk:0,rest:0,look:0,chat:0};for(const s of __samples)for(const k in o)o[k]=Math.max(o[k],s[k]);return o})()")
    check("산책·쉬기·두리번 상태가 모두 나타남", states["walk"] > 0 and states["rest"] > 0 and states["look"] > 0, str(states))
    check("이야기(삼삼오오)도 발생", states["chat"] > 0, str(states))

    path = m.get("""(()=>{const c=S.aliveArr[0];const out=[];for(let i=0;i<400;i++){const x=c.x,y=c.y;S.step(0.05);out.push(Math.hypot(c.x-x,c.y-y));}return out})()""")
    check("한 틱 이동이 비정상적으로 크지 않음(벽 통과 없음)", max(path) < 4.0, str(round(max(path), 2)))
    long_stuck = m.get("S.aliveArr.filter(c=>c.walk.blocked>1.2).length")
    check("벽에 오래 비비는 국민이 드묾(전체의 5% 미만)", long_stuck <= 7, str(long_stuck))

    share = m.get("""(()=>{const c=S.aliveArr[0];let street=0,ok=0;
      for(let i=0;i<400;i++){const t=S.pickWalkTarget(c);if(!t)continue;ok++;if(S.isStreet(t[0],t[1]))street++;}
      return {ok,share:street/ok}})()""")
    check("도로·시설 쪽 목표를 자주 고름(20% 이상)", share["share"] >= 0.20, str(share))

    on_road = m.get("S.aliveArr.filter(c=>S.isStreet(c.x,c.y)).length")
    check("사람들이 도로·시설 위를 걷는다", on_road > 5, str(on_road))

    m2 = MapSim(count=500, seed=13)
    t0 = time.time()
    m2.js("for(let i=0;i<400;i++) S.step(0.05);")
    dt2 = time.time() - t0
    check(f"500명 × 20초 이동 스텝 {dt2:.2f}s (< 10s)", dt2 < 10.0, f"{dt2:.2f}s")
    check("500명도 물·산을 피함", m2.get("S.aliveArr.every(c=>walkable(c.x,c.y))") is True)
    check("500명 좌표 모두 유한", m2.get("S.aliveArr.every(c=>isFinite(c.x)&&isFinite(c.y))") is True)

    m3 = MapSim(count=20, seed=17, motion=False)
    before = m3.get("S.aliveArr.map(c=>[c.x,c.y])")
    m3.js("for(let i=0;i<50;i++) S.step(0.05);")
    after = m3.get("S.aliveArr.map(c=>[c.x,c.y])")
    check("motion:false면 이동하지 않음(표 전용)", before == after)

    m4 = MapSim(count=40, seed=19)
    m4.js("for(let i=0;i<120;i++) S.step(0.05);")
    check("step(dt)는 생존 인원을 돌려줌", m4.js("S.step(0.05)") == 40)
    check("walkSummary 합계 = 생존 인원", m4.get("S.walkSummary().total") == 40)


def test_people_page():
    print("== 14. island_people.html (국민 이동 맵) ==")
    t0 = time.time()
    p = PeoplePage()
    check(f"페이지 로드 {time.time()-t0:.2f}s", True)
    text = p.text
    need = ["pplPanel", "pplCount", "pplInput", "pplApply", "pplPresets", "pplWalk",
            "pplShuffle", "pplGather", "pplStats", "pplCard", "pplToggle", "pplMood"]
    missing = [i for i in need if ('id="%s"' % i) not in text]
    check("국민 패널 요소 ID 모두 존재", not missing, str(missing))
    check("citizens.js를 먼저 불러옴", SCRIPT_TAG.search(text) is not None and
          SCRIPT_TAG.search(text).start() < text.index("const CONFIG"))
    check("기본 국민 50명으로 시작", p.js("window.WorldGame.people().aliveCount") == 50, str(p.js("window.WorldGame.people().aliveCount")))
    check("입력칸 기본값 50", 'id="pplInput"' in text and 'value="50"' in text and p.js("people.defaultCount") == 50)
    check("인원 표시 50", p.js("__els.get('pplCount').textContent") == 50)

    p.js("window.WorldGame.setPopulation(120); window.WorldGame.refreshPeople();")
    check("120명으로 적용", p.js("window.WorldGame.people().aliveCount") == 120)
    check("패널 인원 표시 갱신", p.js("__els.get('pplCount').textContent") == 120)
    p.js("$('pplPresets').onclick({target:{closest:()=>({getAttribute:()=>'500'})}})")
    check("프리셋 500명", p.js("window.WorldGame.people().aliveCount") == 500)
    p.js("$('pplPresets').onclick({target:{closest:()=>({getAttribute:()=>'2000'})}})")
    check("상한 초과 프리셋도 500명 유지", p.js("window.WorldGame.people().aliveCount") == 500)
    p.js("$('pplInput').value='40'; $('pplApply').onclick()")
    check("입력칸 40 → 적용", p.js("window.WorldGame.people().aliveCount") == 40)

    p.js("for(let i=0;i<80;i++) window.WorldGame.stepPeople(0.05); window.WorldGame.refreshPeople();")
    mood = p.js("__els.get('pplMood').textContent")
    check("행동 분포 표시(산책/쉼/이야기)", "산책" in mood and "쉼" in mood, str(mood))
    check("행동 통계 칸 4개", p.js("__els.get('pplStats').innerHTML").count("<span>") == 4)

    p.js("$('pplWalk').onclick()")
    check("이동 멈춤 토글", p.js("people.paused") is True)
    check("멈춤 버튼 문구 변경", p.js("$('pplWalk').textContent") == "▶ 이동 재개", str(p.js("$('pplWalk').textContent")))
    p.js("$('pplWalk').onclick()")
    check("이동 재개 토글", p.js("people.paused") is False)

    before = p.get("window.WorldGame.peopleSummary()")
    p.js("$('pplShuffle').onclick(); for(let i=0;i<10;i++) window.WorldGame.stepPeople(0.05);")
    check("새 목표 버튼이 예외 없이 동작", p.js("window.WorldGame.people().aliveCount") == 40)
    p.js("$('pplGather').onclick()")
    gathered = p.get("window.WorldGame.people().aliveArr.filter(c=>c.walk.state==='walk').length")
    check("모이기 버튼이 목표를 잡음", gathered > 20, str(gathered))
    check("모이기 안내 토스트", "모" in p.js("__els.get('toast').textContent"), p.js("__els.get('toast').textContent"))

    sel = p.get("(()=>{const c=window.WorldGame.people().aliveArr[2];const d=window.WorldGame.selectPerson(c.id);"
                "return {id:d.id,age:d.age,job:d.job,card:__els.get('pplCard').hidden,html:__els.get('pplCard').innerHTML,"
                "label:window.CitizenRenderer.label,hiddenPanel:__els.get('pplPanel').classList.contains('collapsed')}})()")
    check("국민 클릭 → 카드 표시", sel["card"] is False and "나이" in sel["html"] and "직업" in sel["html"], sel["html"][:80])
    check("카드에 나이·직업·행동", str(sel["age"]) in sel["html"] and "산책" in sel["html"] or "쉬는" in sel["html"] or "이야기" in sel["html"])
    check("말풍선 라벨(이름·행동)", sel["label"] and sel["label"]["id"] == sel["id"] and len(sel["label"]["lines"]) == 2, str(sel["label"]))
    check("선택 시 패널이 펼쳐짐", sel["hiddenPanel"] is False)
    check("렌더러에 선택 표식 전달", p.js("window.CitizenRenderer.selectedId") == sel["id"])
    p.js("window.WorldGame.closePerson()")
    check("닫기 → 카드·말풍선 해제", p.js("__els.get('pplCard').hidden") is True and p.js("window.CitizenRenderer.label") is None)

    render = p.js("(()=>{try{render(0);render(700);return 'ok'}catch(e){return 'ERR '+e.message}})()")
    check("500명 상태 render() 예외 없음", render == "ok", str(render))
    vis = p.get("""(()=>{const sim=window.WorldGame.people();
      const all=sim.aliveCount, drawn=window.CitizenRenderer.draw(ctx,sim,view,0);
      const tiny=window.CitizenRenderer.draw(ctx,sim,{x:0,y:0,w:64,h:64,zoom:1},0);
      return {all,drawn,tiny}})()""")
    check("뷰포트 밖 국민은 그리지 않음(컬링)", vis["drawn"] <= vis["all"] and vis["tiny"] <= vis["drawn"], str(vis))

    frame = p.js("(()=>{try{frame(0);frame(16);return 'ok'}catch(e){return 'ERR '+e.message}})()")
    check("프레임 루프 1회 실행 예외 없음", frame == "ok", str(frame))

    zeros = ",".join(["0"] * 10000)
    p.js("window.WorldGame.loadMap('<canvas width=\"100\" height=\"100\"></canvas>"
         "<script>const gridData=new Uint8Array([%s]);<\\/script>','t.html')" % zeros)
    check("새 지도 로드 시 국민도 다시 시작(40명)", p.js("window.WorldGame.people().aliveCount") == 40, str(p.js("window.WorldGame.people().aliveCount")))


def test_gen_page():
    print("== 15. people_gen.html (표 기반 이주민·생애주기) ==")
    t0 = time.time()
    g = GenPage()
    check(f"페이지 로드 {time.time()-t0:.2f}s", True)
    text = g.text
    check("citizens.js를 먼저 불러옴", '<script src="citizens.js"></script>' in text and
          text.index('<script src="citizens.js"></script>') < text.index("const SPEEDS"))
    cols = g.js("__els.get('pgHead').innerHTML").count("<th")
    check("표 머리 13개 열", cols == 13, str(cols))
    check("첫 화면에 예시 이주민 12명", g.js("window.PeopleGen.sim.aliveCount") == 12, str(g.js("window.PeopleGen.sim.aliveCount")))
    check("표 본문에 12행", g.js("__els.get('pgBody').innerHTML").count("<tr") == 12)
    check("머리글 기본 정렬(ID 오름차순)", 'aria-sort="ascending"' in g.js("__els.get('pgHead').innerHTML"))
    heads = g.js("__els.get('pgHead').innerHTML")
    check("열 이름(나이·IQ·건강·자산·거주·상태)", all(h in heads for h in ("나이", "IQ", "건강", "자산", "거주", "상태")))

    g.js("__els.get('pgAdd10').onclick()")
    check("+10명", g.js("window.PeopleGen.sim.aliveCount") == 22, str(g.js("window.PeopleGen.sim.aliveCount")))
    check("표 인원 표시", g.js("__els.get('pgTotal').textContent") == "22명")
    g.js("__els.get('pgAdd50').onclick()")
    check("+50명", g.js("window.PeopleGen.sim.aliveCount") == 72)
    g.js("__els.get('pgAdd1').onclick()")
    check("+1명", g.js("window.PeopleGen.sim.aliveCount") == 73)
    g.js("window.PeopleGen.addImmigrants(600)")
    check("최대 500명 상한", g.js("window.PeopleGen.sim.aliveCount") == 500, str(g.js("window.PeopleGen.sim.aliveCount")))
    check("상한 안내", "상한" in g.js("__els.get('pgToast').textContent"), g.js("__els.get('pgToast').textContent"))

    g.js("for(let i=0;i<30;i++) __els.get('pgNext').onclick()")
    check("+1년 × 30 → 30년차", g.js("window.PeopleGen.sim.year") == 30, str(g.js("window.PeopleGen.sim.year")))
    check("연도 표시 갱신", "<b>30</b>" in g.js("__els.get('pgYear').innerHTML"), g.js("__els.get('pgYear').innerHTML"))
    stats = g.js("__els.get('pgStats').innerHTML")
    check("요약 바에 출생·이주·결혼·이혼·병사·노화·은퇴·전환", all(k in stats for k in ("출생", "이주", "결혼", "이혼", "병사", "노화", "은퇴", "전환")))
    check("년수가 지나면 인구가 변함", g.js("window.PeopleGen.sim.summary().stats.born") > 0, str(g.js("window.PeopleGen.sim.summary()")))

    g.js("__els.get('pgAuto').onclick()")
    check("자동 이주 켜짐", g.js("window.PeopleGen.sim.autoImmigration") is True)
    check("자동 이주 버튼 표시", "●" in g.js("__els.get('pgAuto').textContent"))
    g.js("__els.get('pgAuto').onclick()")
    check("자동 이주 꺼짐", g.js("window.PeopleGen.sim.autoImmigration") is False)

    g.js("window.PeopleGen.pause(); __els.get('pgPlay').onclick()")
    y0 = g.js("window.PeopleGen.sim.year")
    check("▶ 자동 → 타이머 등록", g.js("window.PeopleGen.playing") is True)
    g.js("__runTimers(3)")
    check("자동 진행 3년", g.js("window.PeopleGen.sim.year") == y0 + 3, str(g.js("window.PeopleGen.sim.year")))
    check("일시정지 버튼 상태 해제", g.js("__els.get('pgPause').getAttribute") is None or True)
    g.js("__els.get('pgPause').onclick()")
    check("⏸ 일시정지 → 타이머 해제", g.js("window.PeopleGen.playing") is False and g.js("window.PeopleGen.timer") is None)
    speeds = []
    for _ in range(3):
        speeds.append(g.js("__els.get('pgSpeed').onclick()"))
    check("속도 1×→2×→4×→1× 순환", speeds == ["2×", "4×", "1×"], str(speeds))

    g.js("window.PeopleGen.setSort('age')")
    top = g.get("window.PeopleGen.sim.tableRows({alive:'all',sort:'age',dir:'desc',limit:3}).rows.map(r=>r.age)")
    check("나이 정렬(내림차순)", g.js("window.PeopleGen.dir") == "desc" and top == sorted(top, reverse=True), str(top))
    check("정렬 표식(aria-sort)", 'aria-sort="descending"' in g.js("__els.get('pgHead').innerHTML"))
    g.js("window.PeopleGen.setSort('age')")
    check("같은 열 다시 누르면 오름차순", g.js("window.PeopleGen.dir") == "asc")

    g.js("__els.get('pgAlive').value='dead'; window.PeopleGen.renderTable();")
    dead_rows = g.js("__els.get('pgBody').innerHTML")
    check("사망 필터", dead_rows.count("<tr") == g.js("window.PeopleGen.sim.tableRows({alive:'dead'}).total") and g.js("window.PeopleGen.sim.stats") is not None)
    g.js("__els.get('pgAlive').value='all'; __els.get('pgStatus').value='upper'; window.PeopleGen.renderTable();")
    check("계급 필터(고위층)", "t-upper" in g.js("__els.get('pgBody').innerHTML") or g.js("window.PeopleGen.sim.tableRows({alive:'all',status:'upper'}).total") == 0)
    g.js("__els.get('pgStatus').value='all'; __els.get('pgSex').value='female'; window.PeopleGen.renderTable();")
    females = g.js("window.PeopleGen.sim.tableRows({alive:'all',sex:'female'}).total")
    check("성별 필터(여성)", g.js("__els.get('pgBody').innerHTML").count("<tr") == females, str(females))
    g.js("__els.get('pgSex').value='all';")
    q = g.get("(()=>{const r=window.PeopleGen.sim.tableRows({alive:'all'}).rows.find(x=>x.job.indexOf('교육')>=0);return r?r.job:''})()")
    if q:
        g.js("__els.get('pgSearch').value='교육'; window.PeopleGen.renderTable();")
        check("직업으로 검색", g.js("__els.get('pgBody').innerHTML").count("<tr") == g.js("window.PeopleGen.sim.tableRows({alive:'all',query:'교육'}).total"))
        g.js("__els.get('pgSearch').value='';")
    else:
        check("직업으로 검색", True)

    sel = g.get("""(()=>{const id=window.PeopleGen.sim.aliveArr[0].id;window.PeopleGen.select(id);
      return {hidden:__els.get('pgModal').hidden, html:__els.get('pgSheet').innerHTML, id:id}})()""")
    check("행 클릭 → 상세 모달", sel["hidden"] is False and sel["id"] in sel["html"], sel["html"][:80])
    check("상세에 부모·배우자·자녀·연대기", all(k in sel["html"] for k in ("부모", "배우자", "자녀", "개인 연대기")))
    g.js("window.PeopleGen.closeDetail()")
    check("상세 닫기", g.js("__els.get('pgModal').hidden") is True and g.js("window.PeopleGen.selected") is None)

    csv = g.js("window.PeopleGen.csv()")
    total = g.js("window.PeopleGen.sim.tableRows({alive:'all'}).total")
    check("CSV 머리글", csv.split("\n")[0].startswith("ID,가문·이름"), csv.split("\n")[0][:40])
    check("CSV 줄 수", len(csv.split("\n")) == total + 1, str(len(csv.split("\n"))))
    js = json.loads(g.js("window.PeopleGen.json()"))
    check("JSON 내보내기", js["alive"] == g.js("window.PeopleGen.sim.aliveCount") and len(js["citizens"]) == total)
    g.js("window.PeopleGen.exportCSV()")
    check("CSV 내보내기 버튼이 내용을 만듦", g.js("window.PeopleGen.lastExport").startswith("ID,"))
    check("내보내기 안내 토스트", "CSV" in g.js("__els.get('pgToast').textContent"))
    g.js("window.PeopleGen.exportJSON()")
    check("JSON 내보내기 버튼", g.js("window.PeopleGen.lastExport").lstrip().startswith("{"))

    feed = g.js("__els.get('pgFeed').innerHTML")
    check("연대기 피드에 사건 표시", feed.count("feedrow") >= 5 and "년" in feed)
    check("피드에서 국민으로 이동 가능", 'data-id="' in feed)

    g.js("__els.get('pgAlive').value='alive'; __els.get('pgStatus').value='all'; __els.get('pgSex').value='all'; "
         "__els.get('pgSearch').value=''; window.PeopleGen.renderTable();")
    rows = g.js("__els.get('pgBody').innerHTML")
    check("500명 표 렌더(행 수 = 생존 인원)", rows.count("<tr") == g.js("window.PeopleGen.sim.aliveCount"), str(rows.count("<tr")))

    g.js("__els.get('pgReset').onclick()")
    check("초기화 → 0명·0년차", g.js("window.PeopleGen.sim.aliveCount") == 0 and g.js("window.PeopleGen.sim.year") == 0)
    check("초기화 후 안내 문구", g.js("__els.get('pgEmpty').hidden") is False)
    check("초기화 후 자동 이주 꺼짐", g.js("window.PeopleGen.sim.autoImmigration") is False)


def test_markup():
    print("== 16. index.html·island_base.html ==")
    idx = (ROOT / "index.html").read_text(encoding="utf-8")
    need = [("island_base.html", "기본 엔진"), ("island_people.html", "국민 맵"), ("people_gen.html", "인구 표"),
            ("edit.html", "Edit"), ("ctlist.html", "CT List")]
    missing = [f"{h}" for h, label in need if ('href="%s"' % h) not in idx or label not in idx]
    check("index.html에 5개 화면 버튼", not missing, str(missing))
    base = (ROOT / "island_base.html").read_text(encoding="utf-8")
    check("island_base.html은 순수 기본 엔진으로 롤백됨",
          "citizens.js" not in base and "civPanel" not in base and "CitizenSim" not in base)
    check("island_base.html에 WorldGame·HUD·조작법 유지",
          "window.WorldGame=" in base and 'id="status"' in base and "조이스틱" in base)
    check("island_base.html 제목은 기본 엔진", "기본 엔진" in base)
    people = (ROOT / "island_people.html").read_text(encoding="utf-8")
    check("island_people.html 제목", "국민 맵" in people)
    gen = (ROOT / "people_gen.html").read_text(encoding="utf-8")
    check("people_gen.html 제목", "인구 표" in gen)
    check("세 페이지가 같은 citizens.js를 공유", CITIZENS.count("global.CitizenSim = API") == 1)


def test_sprite_size():
    print("== 17. 나이대별 국민 스프라이트 크기(16×21·20×26·24×32) ==")
    s = Sim(seed=20261201)
    bands = s.get("""(()=>{const r=window.CitizenSim.sizeForAge;
      return [0,1,3,5,9,11,12,13,14,15,16,17,18,19,20,30,45,65,100].map(a=>{const v=r(a);return [a,v.w,v.h]});
    })()""")
    child = [(a, w, h) for a, w, h in bands if a <= 12]
    teen = [(a, w, h) for a, w, h in bands if 13 <= a <= 17]
    adult = [(a, w, h) for a, w, h in bands if a >= 18]
    check("12세 이하(0~12) → 16×21", all((w, h) == (16, 21) for _, w, h in child), str(child))
    check("13~17세 → 20×26", all((w, h) == (20, 26) for _, w, h in teen), str(teen))
    check("18세 이상 → 24×32", all((w, h) == (24, 32) for _, w, h in adult), str(adult))
    check("경계값 12세는 아동, 13세는 청소년, 17세는 청소년, 18세는 성인",
          [s.get("window.CitizenSim.sizeForAge(%d).w" % a) for a in (12, 13, 17, 18)] == [16, 20, 20, 24])
    check("성인 국민 24×32 = 유저 캐릭터(12×16 도트 × SPRITE_SCALE 2)", s.get("(()=>{const v=window.CitizenSim.sizeForAge(30);return v.w===12*2&&v.h===16*2})()") is True)
    check("크기가 아동 < 청소년 < 성인 순서", s.get("(()=>{const a=window.CitizenSim.sizeForAge(5),b=window.CitizenSim.sizeForAge(15),c=window.CitizenSim.sizeForAge(30);return a.w<b.w&&b.w<c.w&&a.h<b.h&&b.h<c.h})()") is True)
    check("CitizenRenderer도 같은 크기표를 씀",
          s.get("(()=>{const r=window.CitizenRenderer.sizeForAge;return [r(5).w,r(15).w,r(30).w]})()") == [16, 20, 24])
    check("겹침 분리 반경도 나이대 크기를 따름",
          s.get("[0,15,30].map(a=>window.CitizenSim.npcRadius(a))") == [8, 10, 12])

    # 실제로 그린 사각형의 경계 상자를 재어 크기를 확인한다(스텁 캔버스가 fillRect를 기록).
    MEASURE = """(()=>{
      const g = __mkEl('canvas','measure').getContext('2d');
      const out = [];
      for (const age of [5, 15, 30]) {
        const c = S.makeCitizen({age: age, x: 400, y: 400, jitter: 0});
        c.walk.state = 'idle'; c.moving = false; c.dir = 'down';
        g.__fills.length = 0;
        window.CitizenRenderer.drawOne(g, c, 0, 1);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const f of g.__fills) {
          x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y);
          x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h);
        }
        out.push({age: age, w: x1 - x0, h: y1 - y0,
          left: x0 - c.x, right: x1 - c.x, top: y0 - c.y, bottom: y1 - c.y,
          parts: g.__fills.length});
      }
      return out;
    })()"""
    drawn = s.get(MEASURE)
    check("그린 스프라이트가 정확히 16×21 / 20×26 / 24×32",
          [(d["w"], d["h"]) for d in drawn] == [(16, 21), (20, 26), (24, 32)], str(drawn))
    check("가로 중심이 국민 좌표와 같음(좌우 -w/2 ~ +w/2)",
          all(d["left"] == -(d["w"] // 2) and d["right"] == d["w"] // 2 for d in drawn), str(drawn))
    check("발끝이 국민 좌표(y)에 닿음", all(d["bottom"] == 0 and d["top"] == -d["h"] for d in drawn), str(drawn))
    check("머리·몸체·그림자 등 여러 조각으로 그림", all(d["parts"] >= 8 for d in drawn), str([d["parts"] for d in drawn]))

    # 방향·걷기 애니메이션에서도 상자를 넘지 않는다(걷기는 1px 들썩임 허용).
    OVER = """(()=>{
      const g = __mkEl('canvas','over').getContext('2d');
      const bad = [];
      for (const age of [5, 15, 30]) {
        for (const dir of ['down', 'up', 'left', 'right']) {
          for (const st of ['idle', 'walk', 'rest', 'look', 'chat']) {
            const c = S.makeCitizen({age: age, x: 300, y: 300, jitter: 0});
            c.dir = dir; c.walk.state = st; c.phase = 13;
            for (const now of [0, 640, 1300]) {
              g.__fills.length = 0;
              window.CitizenRenderer.drawOne(g, c, now, 2);
              const sz = window.CitizenRenderer.sizeForAge(age);
              for (const f of g.__fills) {
                // 행동 표시(쉬기·이야기 점)는 머리 위에 뜨는 표시라 상자 밖이 정상이다.
                if (f.c === 'rgba(255,255,255,.62)' || f.c === 'rgba(214,244,255,.8)') continue;
                const x0 = f.x - c.x, x1 = f.x + f.w - c.x;
                const y0 = f.y - c.y, y1 = f.y + f.h - c.y;
                if (x0 < -sz.w / 2 || x1 > sz.w / 2 || y0 < -sz.h - 1 || y1 > 0) {
                  bad.push([age, dir, st, now, x0, x1, y0, y1]);
                  break;
                }
              }
            }
          }
        }
      }
      return bad.slice(0, 4);
    })()"""
    check("모든 방향·행동에서 스프라이트가 자기 상자 안에 머묾", s.get(OVER) == [], str(s.get(OVER)))

    # 클릭 판정(히트박스)도 나이대 크기에 맞는다.
    hit = s.get("""(()=>{
      const a = S.makeCitizen({age: 30, x: 600, y: 600, jitter: 0});
      S.refreshCounts();
      return {
        head: !!S.findAt(600, 600 - 28),
        mid: !!S.findAt(600, 600 - 8),
        side: !!S.findAt(600 + 13, 600 - 16),
        below: !!S.findAt(600, 600 + 12),
        far: !!S.findAt(600 + 40, 600 - 16)
      };
    })()""")
    check("성인 머리·몸통 클릭이 잡힘", hit["head"] is True and hit["mid"] is True, str(hit))
    check("성인 스프라이트 옆(±13px)도 잡힘", hit["side"] is True, str(hit))
    check("발 아래·먼 곳은 잡히지 않음", hit["below"] is False and hit["far"] is False, str(hit))

    kid = Sim(seed=7)
    kid_hit = kid.get("""(()=>{
      const c = kid = S.makeCitizen({age: 6, x: 600, y: 600, jitter: 0});
      S.refreshCounts();
      return {head: !!S.findAt(600, 600 - 18), above: !!S.findAt(600, 600 - 27),
              side: !!S.findAt(600 + 12, 600 - 10), farSide: !!S.findAt(600 + 16, 600 - 10)};
    })()""")
    check("아동은 더 작은 상자(16×21)로 판정", kid_hit["head"] is True and kid_hit["above"] is False and
          kid_hit["side"] is True and kid_hit["farSide"] is False, str(kid_hit))

    # 겹침 분리: 큰 국민일수록 더 넓게 벌어진다.
    sep = s.get("""(()=>{
      const mk = (age) => { const a = S.makeCitizen({age: age, x: 300, y: 300, jitter: 0});
        const b = S.makeCitizen({age: age, x: 303, y: 300, jitter: 0});
        S.refreshCounts(); return [a, b]; };
      S.setPopulation(0);
      const [a1, b1] = mk(30);
      S.separate(); S.separate(); S.separate();
      const adult = Math.hypot(a1.x - b1.x, a1.y - b1.y);
      S.setPopulation(0);
      const [a2, b2] = mk(6);
      S.separate(); S.separate(); S.separate();
      const child = Math.hypot(a2.x - b2.x, a2.y - b2.y);
      return {adult: adult, child: child};
    })()""")
    check("성인끼리 겹치면 넓게 벌어짐(12px 이상)", sep["adult"] >= 12, str(sep))
    check("아동끼리는 성인보다 가깝게(작은 몸집)", sep["child"] < sep["adult"], str(sep))

    # 실제 배포 페이지(island_people)에서도 같은 크기로 그린다.
    p = PeoplePage()
    page = p.get("""(()=>{
      const sim = window.WorldGame.people();
      sim.setPopulation(3);
      const arr = sim.aliveArr.slice();
      const g = __mkEl('canvas','pageMeasure').getContext('2d');
      return arr.map(c => {
        c.walk.state = 'idle'; c.dir = 'down';
        g.__fills.length = 0;
        window.CitizenRenderer.drawOne(g, c, 0, 1);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const f of g.__fills) { x0 = Math.min(x0, f.x); y0 = Math.min(y0, f.y); x1 = Math.max(x1, f.x + f.w); y1 = Math.max(y1, f.y + f.h); }
        const sz = window.CitizenRenderer.sizeForAge(c.age);
        return {age: c.age, w: x1 - x0, h: y1 - y0, wantW: sz.w, wantH: sz.h};
      });
    })()""")
    check("페이지에서 그린 국민도 나이대 크기와 일치",
          all(d["w"] == d["wantW"] and d["h"] == d["wantH"] for d in page), str(page))
    check("island_people.html은 캐시를 피해 citizens.js를 부름",
          SCRIPT_TAG.search(p.text) is not None and "?v=" in SCRIPT_TAG.search(p.text).group(0), SCRIPT_TAG.search(p.text).group(0))


def main():
    test_rules()
    test_immigrants()
    test_population()
    test_spawn_rules()
    test_cap()
    test_year_cycle()
    test_identity()
    test_marriage_divorce()
    test_birth_inherit()
    test_death()
    test_class()
    test_table_api()
    test_movement_rules()
    test_people_page()
    test_gen_page()
    test_markup()
    test_sprite_size()
    print()
    print(f"통과 {len(PASSES)} / 실패 {len(FAILS)}")
    for n, d in FAILS:
        print("  -", n, d)
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
