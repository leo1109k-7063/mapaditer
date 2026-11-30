#!/usr/bin/env python3
"""mapaditer 타일 호환(newmap 2.0: 8·51·81·82) 검증 스크립트.

브라우저/Node 없이 QuickJS로 각 HTML 페이지의 <script>를 실제로 실행해서
  - 게임 엔진(island_base.html): 맵 파싱·타일 검증·색 렌더링·통행 규칙
  - 에디터(edit.html, medit.html): 브러시 그리기·색 렌더링·타일 검증·HTML 내보내기
를 확인한다. 캔버스는 DOM 스텁(tests/dom_stub.js)으로 대신하므로 fillStyle/fillRect와
putImageData 픽셀 데이터까지 검사할 수 있다.

실행:  python3 tests/tile_compat_test.py
필요:  pip install quickjs
"""
import json
import pathlib
import re
import sys

try:
    import quickjs
except ImportError:  # pragma: no cover
    sys.exit("quickjs가 필요합니다: pip install quickjs")

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
NEWMAP = ROOT.parent / "newmap"
STUB = (HERE / "dom_stub.js").read_text(encoding="utf-8")

FAILS, PASSES = [], []


def check(name, cond, detail=""):
    if cond:
        PASSES.append(name)
        print(f"  PASS  {name}")
    else:
        FAILS.append((name, detail))
        print(f"  FAIL  {name}  {detail}")


def page_script(path):
    """페이지의 <script> 본문 중 가장 긴 것(코드 블록)을 꺼낸다."""
    text = path.read_text(encoding="utf-8")
    blocks = re.findall(r"<script(?:\s[^>]*)?>(.*?)</script>", text, re.S)
    return text, max(blocks, key=len)


class Page:
    def __init__(self, path):
        self.path = path
        self.ctx = quickjs.Context()
        self.ctx.eval(STUB)
        self.text, self.body = page_script(path)
        self.ctx.eval(self.body)

    def js(self, code):
        return self.ctx.eval(code)

    def get(self, expr):
        # const/let 선언은 globalThis 프로퍼티가 아니므로 eval로 읽고,
        # JS 객체는 JSON으로 직렬화해 파이썬 dict로 받는다.
        return json.loads(self.ctx.eval("JSON.stringify(" + expr + ")"))


def grid_literal(codes, width=500):
    """codes: [(x, y, code), ...] -> {width}x{width} Uint8Array 리터럴 (나머지는 0=육지)"""
    grid = [0] * (width * width)
    for x, y, c in codes:
        grid[y * width + x] = c
    return "new Uint8Array([" + ",".join(map(str, grid)) + "])"


EXPECTED_COLORS = {0: "#4CAF50", 1: "#1A237E", 2: "#00BCD4", 3: "#1B5E20", 4: "#FFFFFF",
                   5: "#BDBDBD", 6: "#424242", 8: "#FFFF00", 51: "#795548",
                   81: "#B8860B", 82: "#FFA500"}

# (0,0)=도로 (1,0)=부두 (2,0)=교량 (3,0)=터널 (4,0)=시청 (5,0)=공항 (6,0)=항구
# (7,0)=산 (8,0)=강 (9,0)=바다 (10,0)=육지
SAMPLE_CODES = [(0, 0, 8), (1, 0, 51), (2, 0, 81), (3, 0, 82), (4, 0, 4), (5, 0, 6),
                (6, 0, 5), (7, 0, 3), (8, 0, 2), (9, 0, 1), (10, 0, 0)]
SAMPLE_COLOR_ORDER = ["#FFFF00", "#795548", "#B8860B", "#FFA500", "#FFFFFF",
                      "#424242", "#BDBDBD", "#1B5E20", "#00BCD4", "#1A237E"]


def test_engine():
    print("== 1. 게임 엔진 island_base.html ==")
    page = Page(ROOT / "island_base.html")
    terrain = page.get("TERRAIN")
    got = {int(k): v["color"] for k, v in terrain.items()}
    check("TERRAIN에 0~6 + 8/51/81/82 모두 존재", got == EXPECTED_COLORS, str(got))
    check("도로(8) 통행 가능", terrain["8"]["pass"] is True)
    check("부두(51) 통행 가능", terrain["51"]["pass"] is True)
    check("교량(81) 통행 가능 + 논리적 수역", terrain["81"]["pass"] is True and terrain["81"].get("water") is True)
    check("터널(82) 통행 가능 + 터널 표식", terrain["82"]["pass"] is True and terrain["82"].get("tunnel") is True)
    check("바다(1)·산(3)은 여전히 통행 불가", terrain["1"]["pass"] is False and terrain["3"]["pass"] is False)
    check("강(2)은 여전히 수영", terrain["2"].get("swim") is True)

    gm = page.get("({w: window.WorldGame.getMap().width, h: window.WorldGame.getMap().height, n: window.WorldGame.getMap().data.length})")
    check("내장 기본 맵(구 0~6) 로드", gm["w"] == 500 and gm["h"] == 500 and gm["n"] == 250000, str(gm))

    # 실제 렌더링 경로(installMap → createImageData/putImageData)로 픽셀 색 확인
    # installMap이 map.bitmap에 putImageData한 픽셀을 그대로 읽는다(실제 렌더 경로).
    page.js(f"""
      installMap(parseMap('<canvas id="mapCanvas" width="500" height="500"></canvas>' +
        '<script>const gridData = {grid_literal(SAMPLE_CODES)};<\\/script>', 'render.html'));
    """)
    px = page.get("""(() => {
        const im = map.bitmap.__ctx.__lastImage;
        const at = (x, y) => { const j = (y * 500 + x) * 4; return [im.data[j], im.data[j+1], im.data[j+2]]; };
        const to = a => '#' + a.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
        const out = {};
        for (let x = 0; x <= 10; x++) out[x] = to(at(x, 0));
        return out;
    })()""")
    want_px = {str(i): EXPECTED_COLORS[c] for i, (_, _, c) in enumerate(SAMPLE_CODES)}
    check("비트맵 픽셀이 newmap 색과 일치(8/51/81/82 포함)", px == want_px, str(px))

    # 렌더 루프(도로/부두/터널 장식 포함)가 새 타일에서도 예외 없이 돈다
    render_err = page.js("""(() => { try { render(0); render(500); return 'ok'; } catch (e) { return 'ERR ' + e.message; } })()""")
    check("render()가 새 타일에서도 동작", render_err == "ok", str(render_err))

    tile_pass = page.get("""(() => {      const probe = (x,y) => passable(x*32+16, y*32+16);
      return {road: probe(0,0), pier: probe(1,0), bridge: probe(2,0), tunnel: probe(3,0),
              city: probe(4,0), airport: probe(5,0), port: probe(6,0), mountain: probe(7,0), sea: probe(9,0)};
    })()""")
    # 1칸 폭 도로/터널/부두도 걸어서 지나갈 수 있어야 한다(주변 산·바다에 막히지 않음)
    narrow = page.get("""(() => {
        const g = new Uint8Array(250000);
        // (20,20)=도로, (21,20)=터널(주변 산), (22,20)=부두(주변 바다), (23,20)=바다
        g[20*500+20] = 8;
        for (let y = 19; y <= 21; y++) for (let x = 20; x <= 22; x++) g[y*500+x] = 3;
        g[20*500+21] = 82;
        for (let y = 19; y <= 21; y++) for (let x = 21; x <= 23; x++) if (!(y===20&&x===21)) g[y*500+x] = 1;
        g[20*500+22] = 51;
        installMap({width:500, height:500, data:g, colors:{}, name:'narrow.html'});
        return {tunnel: passable(21*32+16, 20*32+16), pier: passable(22*32+16, 20*32+16),
                sea: passable(23*32+16, 20*32+16), mountain: passable(20*32+16, 21*32+16)};
    })()""")
    check("1칸 폭 터널·부두도 통행 가능", narrow["tunnel"] and narrow["pier"], str(narrow))
    check("바다·산은 1칸 폭에서도 막힘", not narrow["sea"] and not narrow["mountain"], str(narrow))

    check("도로·부두·교량·터널·시설 위에서 이동 가능",
          all(tile_pass[k] for k in ("road", "pier", "bridge", "tunnel", "city", "airport", "port")), str(tile_pass))
    check("산·바다는 여전히 막힘", not tile_pass["mountain"] and not tile_pass["sea"], str(tile_pass))

    sample_path = NEWMAP / "test_example" / "synthetic.html"
    if sample_path.exists():
        sample = sample_path.read_text(encoding="utf-8")
        page.js("globalThis.__SAMPLE = " + json.dumps(sample))
        res = page.get("""(() => {
            const m = parseMap(__SAMPLE, 'synthetic.html');
            const seen = Array.from(new Set(m.data)).sort((a,b)=>a-b);
            return {w: m.width, h: m.height, n: m.data.length, codes: seen, colors: m.colors};
        })()""")
        check("newmap synthetic.html 파싱(500×500)", res["w"] == 500 and res["n"] == 250000, str(res["n"]))
        check("synthetic.html의 도로(8)·부두(51) 인식", 8 in res["codes"] and 51 in res["codes"], str(res["codes"]))
        check("synthetic.html 색표 유지", res["colors"]["8"] == "#FFFF00" and res["colors"]["51"] == "#795548")
    else:
        check("newmap synthetic.html 존재", False, str(sample_path))

    bad = page.js("""(() => {
        try {
            parseMap('<canvas width="2" height="2"></canvas><script>const gridData = new Uint8Array([0,0,0,7]);<\\/script>', 'bad.html');
            return 'no-error';
        } catch (e) { return e.message; }
    })()""")
    check("알 수 없는 타일(7)은 거부", "지원하지 않는 타일 번호" in str(bad), str(bad))

    custom = page.js("""(() => {
        const t = '<canvas id="mapCanvas" width="2" height="2"></canvas>' +
          '<script>const gridData = new Uint8Array([0,8,51,82]); const colors={"8":"#123456"};<\\/script>';
        return parseMap(t, 'custom.html').colors['8'];
    })()""")
    check("newmap 형식 const colors={...}의 색을 읽음", custom == "#123456", str(custom))


def test_edit():
    print("== 2. 데스크톱 에디터 edit.html ==")
    pg = Page(ROOT / "edit.html")
    pg.js(f"gridData = {grid_literal(SAMPLE_CODES)}; redrawGrid();")
    fills = pg.get("__els.get('gridCanvas').__ctx.__fills.map(f => f.c)")
    check("redrawGrid가 새 타일 색으로 그린다", fills[:10] == SAMPLE_COLOR_ORDER, str(fills[:10]))
    check("육지(0)는 기존처럼 투명(배경 유지)", len(fills) == 10, str(len(fills)))

    painted = pg.get("""(() => {
        gridData = new Uint8Array(250000);
        gridData[100*500+100] = 4;                  // 시설은 덮지 않아야 함
        setBrush('road');
        const s = scale; scale = 1;
        lastCoord = {x: 100, y: 100};
        paint({clientX: 100, clientY: 100});
        scale = s;
        let roads = 0; for (const v of gridData) if (v === 8) roads++;
        return {roads, city: gridData[100*500+100]};
    })()""")
    check("도로 브러시로 8을 칠한다", painted["roads"] > 0, str(painted))
    check("시설(4) 타일은 브러시가 덮지 않는다", painted["city"] == 4, str(painted))

    for tool, code in (("pier", 51), ("bridge", 81), ("tunnel", 82)):
        got = pg.js(f"""(() => {{
            gridData = new Uint8Array(250000);
            setBrush('{tool}');
            const s = scale; scale = 1;
            lastCoord = {{x: 200, y: 200}};
            paint({{clientX: 200, clientY: 200}});
            scale = s;
            let n = 0; for (const v of gridData) if (v === {code}) n++;
            return n;
        }})()""")
        check(f"브러시 '{tool}' → 코드 {code} 기록", got > 0, str(got))

    # 기존 시설 스탬프가 새 브러시 추가로 깨지지 않았는지
    for tool, code, size in (("city", 4, 6), ("port", 5, 50), ("airport", 6, 500)):
        got = pg.get(f"""(() => {{
            gridData = new Uint8Array(250000);
            setBrush('{tool}');
            const s = scale; scale = 1;
            lastCoord = {{x: 300, y: 300}};
            paint({{clientX: 300, clientY: 300}});
            scale = s;
            let n = 0; for (const v of gridData) if (v === {code}) n++;
            return {{n}};
        }})()""")
        check(f"시설 스탬프 '{tool}'가 {size}칸을 칠한다(기존 동작)", got["n"] == size, str(got))

    val = pg.js("JSON.stringify([validateTileValues(new Uint8Array([0,8,51,81,82])).unknown,"
                "validateTileValues(new Uint8Array([0,7,9])).unknown])")
    check("타일 검증: 지원 코드 통과 / 미지원 코드 검출", val == '[[],[7,9]]', val)

    pg.js(f"gridData = {grid_literal(SAMPLE_CODES)}; generateHTMLCode();")
    exported = pg.js("__els.get('codeOutput').value")
    need = ["8: '#FFFF00'", "51: '#795548'", "81: '#B8860B'", "82: '#FFA500'"]
    check("내보낸 HTML에 8/51/81/82 색 포함", all(x in exported for x in need), str([x for x in need if x not in exported]))

    eng = Page(ROOT / "island_base.html")
    eng.js("globalThis.__EXPORTED = " + json.dumps(exported))
    rt = eng.get("""(() => {
        const m = parseMap(__EXPORTED, 'exported.html');
        const seen = Array.from(new Set(m.data)).sort((a,b)=>a-b);
        return {n: m.data.length, codes: seen};
    })()""")
    check("에디터 내보내기 → 엔진 파싱 왕복(8/51/81/82 유지)",
          rt["n"] == 250000 and {8, 51, 81, 82}.issubset(set(rt["codes"])), str(rt["codes"]))
    return pg


def test_medit():
    print("== 3. 모바일 에디터 medit.html ==")
    pg = Page(ROOT / "medit.html")
    pg.js(f"gridData = {grid_literal(SAMPLE_CODES)}; redrawGrid();")
    fills = pg.get("__els.get('gridCanvas').__ctx.__fills.map(f => f.c)")
    check("redrawGrid가 새 타일 색으로 그린다", fills[:10] == SAMPLE_COLOR_ORDER, str(fills[:10]))

    res = pg.get("""(() => {
        gridData = new Uint8Array(250000);
        gridData[50*500+50] = 5;                    // 시설 보존 확인용
        setBrush('tunnel');
        paintLine(50, 50, 50, 50);
        let tunnel = 0, port = 0;
        for (const v of gridData) { if (v === 82) tunnel++; if (v === 5) port++; }
        return {tunnel, port};
    })()""")
    check("터널(82) 브러시 동작", res["tunnel"] > 0, str(res))
    check("시설(5) 타일 보존", res["port"] == 1, str(res))

    for tool, code in (("road", 8), ("pier", 51), ("bridge", 81)):
        got = pg.js(f"""(() => {{
            gridData = new Uint8Array(250000);
            setBrush('{tool}');
            paintLine(70, 70, 80, 70);
            let n = 0; for (const v of gridData) if (v === {code}) n++;
            return n;
        }})()""")
        check(f"브러시 '{tool}' → 코드 {code} 기록", got > 0, str(got))

    stamp = pg.get("""(() => {
        gridData = new Uint8Array(250000);
        setBrush('city');
        paintLine(300, 300, 300, 300);
        let n = 0; for (const v of gridData) if (v === 4) n++;
        return {n};
    })()""")
    check("시설 스탬프 'city'가 6칸을 칠한다(기존 동작)", stamp["n"] == 6, str(stamp))

    pg.js("gridData = new Uint8Array(250000); gridData[9*500+9] = 82; generateHTMLCode();")
    mex = pg.js("__els.get('codeOutput').value")
    check("내보내기에 82 색 포함", "82: '#FFA500'" in mex, "missing")
    mval = pg.js("JSON.stringify(validateTileValues(new Uint8Array([0,8,51,81,82,99])).unknown)")
    check("타일 검증이 미지원 코드(99) 검출", mval == "[99]", mval)


def main():
    test_engine()
    test_edit()
    test_medit()
    print()
    print(f"통과 {len(PASSES)} / 실패 {len(FAILS)}")
    for n, d in FAILS:
        print("  -", n, d)
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
