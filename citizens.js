/*!
 * citizens.js — 신대한국 국가 게임 프젝 규칙 기반 국민 시뮬레이션
 * ------------------------------------------------------------------
 * · 이주민 생성(수동/자동) + 연도별 생애주기(나이·거주·성장·취업·은퇴)
 * · 결혼·이혼·출생·병사·노화 사망, IQ/건강 유전 공식, 계급 제도
 * · 생존 인구 상한 MAX_POPULATION = 500
 *
 * 구성
 *   window.CitizenSim      … 순수 시뮬레이션 로직(DOM 없이 동작, 테스트 대상)
 *                           (이주민 생성·생애주기·산책 이동·표/CSV 내보내기)
 *   window.CitizenRenderer … 맵 위 국민 렌더링(뷰포트 안만 그림)
 *   (화면별 UI는 island_people.html·people_gen.html이 직접 만든다)
 *
 * island_people.html(국민 이동 맵), people_gen.html(인구 표)이
 * <script src="citizens.js"></script> 로 먼저 불러온다.
 */
(function (global) {
  'use strict';

  /* ── 0. 규칙 상수 ─────────────────────────────────────────────── */
  const MAX_POPULATION = 500;      // 생존 인구 상한
  const IQ_MIN = 50, IQ_MAX = 180; // IQ 클램프
  const ADULT_AGE = 20;            // 성인(취업) 나이
  const TEEN_FROM = 13, TEEN_TO = 20; // 성정체성·성적 취향 변화 구간
  const RETIRE_AGE = 65;           // 은퇴 나이
  const AGE_CAP = 100;             // 고령 상한(이 나이에 노화 사망)
  const MEGA_WEALTH = 300000;      // 만원 단위, 30억 = 메가 재력가
  const COUPLE_AGE_GAP = 15;       // 결혼 가능 나이 차
  const FERTILE_MIN = 20, FERTILE_MAX = 45;

  const SEX_WEIGHT = [['male', 49], ['female', 50], ['none', 1]];

  const SURNAME_WEIGHT = [
    ['김', 20], ['이', 15], ['박', 9], ['최', 5], ['정', 5], ['강', 4], ['조', 4], ['윤', 4],
    ['장', 3], ['임', 3], ['한', 3], ['오', 3], ['서', 3], ['신', 3], ['권', 2], ['황', 2],
    ['안', 2], ['송', 2], ['류', 2], ['전', 2], ['홍', 2], ['고', 1], ['문', 1], ['손', 1],
    ['양', 1], ['배', 1], ['백', 1], ['허', 1], ['유', 1], ['남', 1], ['심', 1], ['노', 1],
    ['하', 1], ['곽', 1], ['성', 1], ['차', 1], ['주', 1], ['우', 1], ['구', 1], ['민', 1]
  ];

  // 기초자치단체 수준 지역 64곳 (맵을 8×8 구역으로 나눠 배정)
  const DISTRICTS = [
    '종로구', '중구', '용산구', '성동구', '광진구', '동대문구', '중랑구', '성북구',
    '강북구', '도봉구', '노원구', '은평구', '서대문구', '마포구', '양천구', '강서구',
    '구로구', '금천구', '영등포구', '동작구', '관악구', '서초구', '강남구', '송파구',
    '강동구', '수원시', '성남시', '고양시', '용인시', '부천시', '안산시', '안양시',
    '남양주시', '화성시', '평택시', '시흥시', '파주시', '의정부시', '김포시', '하남시',
    '춘천시', '원주시', '강릉시', '청주시', '충주시', '천안시', '아산시', '전주시',
    '익산시', '군산시', '목포시', '순천시', '여수시', '포항시', '경주시', '구미시',
    '창원시', '진주시', '김해시', '해운대구', '수영구', '부산진구', '연수구', '달서구'
  ];

  const GIVEN_MALE = [
    '민준', '서준', '도윤', '예준', '시우', '하준', '지호', '주원', '지후', '준서',
    '건우', '현우', '우진', '선우', '서진', '연우', '유준', '정우', '승현', '지훈',
    '태윤', '동하', '은찬', '재윤', '시윤', '수호', '지환', '하람', '태오', '규민',
    '찬우', '민재', '영재', '도현', '승민', '진우', '한결', '시완', '재현', '경민',
    '상우', '태민', '형준', '성민', '유찬', '재원', '도경', '현준', '우빈', '강민'
  ];
  const GIVEN_FEMALE = [
    '서연', '지우', '하은', '지유', '민서', '수아', '지아', '서윤', '채원', '하윤',
    '지민', '예린', '수빈', '다은', '유진', '소윤', '예은', '가윤', '나연', '지수',
    '유나', '하린', '시은', '윤아', '아린', '보민', '채린', '서아', '다인', '은서',
    '지현', '소미', '혜원', '주아', '연서', '가은', '유림', '세아', '미르', '나래',
    '다혜', '보라', '지혜', '현아', '솔지', '은지', '민지', '정원', '희원', '가온'
  ];

  // 패들렛 직업 분류 (티어 5급 → 1급 순서)
  const JOBS = {
    'G&L': {label: '공공행정/사법', titles: ['서기', '주무관', '사무관', '서기관', '고위공무원(1급)']},
    'F&L': {label: '금융/경제', titles: ['창구직원', '대리', '지점장', '투자은행가', '금융총재']},
    'HT&R&D': {label: '첨단기술/연구', titles: ['연구보조', '연구원', '선임연구원', '수석연구원', '연구소장']},
    'M&E': {label: '제조/에너지', titles: ['작업원', '기술자', '공정관리자', '공장장', '에너지총괄']},
    'A&E': {label: '농수축산/환경', titles: ['농장일꾼', '농부', '축산업자', '농협이사', '환경감독']},
    'H&E': {label: '보건/의료', titles: ['간호조무사', '간호사', '전공의', '전문의', '병원장']},
    'E&A': {label: '교육/문화', titles: ['보조교사', '교사', '교감', '교수', '학장']},
    'C&I': {label: '건설/인프라', titles: ['인부', '기능공', '현장반장', '건설기사', '시공총괄']},
    'C&S': {label: '유통/요식', titles: ['종업원', '점원', '점장', '유통관리자', '유통재벌']},
    'S&U': {label: '특수/음지', titles: ['심부름꾼', '정보상', '밀수업자', '브로커', '조직두목']},
    'REL': {label: '종교(육각수음교)', titles: ['신도', '전도사', '목사', '대주교', '교주']}
  };
  const JOB_CODES = Object.keys(JOBS);
  const APTITUDE_WEIGHT = [
    ['G&L', 10], ['F&L', 10], ['HT&R&D', 10], ['M&E', 12], ['A&E', 9], ['H&E', 9],
    ['E&A', 11], ['C&I', 12], ['C&S', 13], ['S&U', 2], ['REL', 2]
  ];
  const INCOME = {1: 9000, 2: 6000, 3: 4200, 4: 3000, 5: 2000}; // 만원/년

  const SEX_LABEL = {male: '남성', female: '여성', none: '무성(장애)'};
  const GENDER_LABEL = {male: '남성', female: '여성', nonbinary: '논바이너리'};
  const ORIENT_LABEL = {hetero: '이성애', homo: '동성애', bi: '양성애', ace: '무성애'};
  const STATUS_LABEL = {upper: '고위층', commoner: '인민', citizen: '시민', minor: '미성년'};

  const SKINS = ['#f5c69e', '#eec39a', '#e3b088', '#d79b6f', '#c98f63', '#f7d3b0'];
  const HAIRS = ['#2b1d17', '#3d2a20', '#53352d', '#6b4a35', '#8a5a3b', '#1d1a18', '#a67c52', '#4c3a2e'];
  const SHIRTS = ['#f7e7a4', '#9ec6e8', '#e8a9a0', '#b9dfae', '#d8b7e6', '#f2c68c', '#a8dcd8', '#e6e0c8', '#c3cfe8'];
  const PANTS = ['#507b99', '#4a4a52', '#6b5a45', '#3f5a48', '#5b4b63', '#7a6a4f'];

  /* ── 0-b. 산책(이동) 규칙 ───────────────────────────────────────
   * 국민은 «걷기 → 잠깐 멈춰 쉬기/두리번거리기 → 새 목표 잡기»를 반복한다.
   * 막히면 각도를 조금씩 틀어 부드럽게 우회하고, 1.2초 넘게 못 움직이면 목표를 버린다.
   * 도로·시설(항구/부두/공항/광장) 쪽 목표를 더 자주 고르고, 가끔 이웃 국민 근처로 모인다. */
  const WALK = {
    ADULT_SPEED: 26, CHILD_SPEED: 21, ELDER_SPEED: 18,   // px/s (32px = 1칸)
    STEP_MAX: 2.2,        // 한 번에 미는 최대 거리(px) — 얇은 벽을 뚫지 않게
    ARRIVE: 5,            // 목표 도달 판정(px)
    TARGET_MIN: 2.5, TARGET_MAX: 13,  // 새 목표 거리(칸)
    ROAD_BIAS: 0.55,      // 도로·시설 쪽 목표를 고를 확률
    GATHER: 0.17,         // 새 목표를 이웃 국민 근처로 잡을 확률(삼삼오오)
    CHAT_SEEK: 0.22,      // 도착했을 때 쉬는 국민과 이야기할 확률
    LOOK_P: 0.45,         // 도착 후 «두리번거리기» 구간(0~LOOK_P)
    REST_P: 0.80,         // 도착 후 «쉬기» 구간(LOOK_P~REST_P), 나머지는 바로 새 목표
    REST_TURNS: 1.6,      // 두리번거리는 동안 방향을 바꾸는 빈도(1/s)
    TURN: [0.5, -0.5, 1.0, -1.0, 1.6, -1.6],   // 우회 각도(rad)
    STUCK_RESET: 1.2      // 이 시간(s) 동안 못 움직이면 목표를 버림
  };
  const ACTIVITY = { walk: '산책 중', rest: '쉬는 중', look: '두리번거리는 중', chat: '이야기 중', idle: '서 있는 중' };
  const WALK_STATES = ['walk', 'rest', 'look', 'chat', 'idle'];

  /* ── 0-c. 국민 스프라이트 크기(나이대별) ───────────────────────
   * 맵 위 국민은 나이대에 따라 다음 픽셀 크기로 «정확히» 그린다.
   *   · 12세 이하(0~12세)   : 16 × 21 px
   *   · 13세 이상 18세 미만 : 20 × 26 px
   *   · 18세 이상(성인)     : 24 × 32 px  ← 유저 캐릭터(12×16 도트 × SPRITE_SCALE 2)와 같은 크기
   * 그림은 24×32 설계 도트로 정의해 두고, 실제 크기에 맞춰 가로·세로를 비례해
   * 정수 픽셀 경계로 그린다(도트 그림자·몸체·머리·말풍선 위치가 모두 따라온다). */
  const SPRITE_DESIGN = {w: 24, h: 32};    // 성인 기준 설계 도트
  const SPRITE_SIZES = {
    child: {w: 16, h: 21},   // age <= 12
    teen: {w: 20, h: 26},    // 13 <= age < 18
    adult: {w: 24, h: 32}    // age >= 18
  };
  const SPRITE_CHILD_MAX_AGE = 12;         // 아동 크기 상한 나이
  const SPRITE_TEEN_MAX_AGE = 17;          // 청소년 크기 상한 나이

  /** 나이 → 스프라이트 크기 {w,h}. 12세 이하 16×21, 13~17세 20×26, 18세 이상 24×32. */
  function sizeForAge(age) {
    const a = Number(age);
    if (!isFinite(a)) return SPRITE_SIZES.adult;
    if (a <= SPRITE_CHILD_MAX_AGE) return SPRITE_SIZES.child;
    if (a <= SPRITE_TEEN_MAX_AGE) return SPRITE_SIZES.teen;
    return SPRITE_SIZES.adult;
  }

  /** 겹침 분리·클릭 판정에 쓰는 반폭(px) — 나이대 크기의 절반 */
  function npcRadius(age) {
    const a = Number(age);
    if (!isFinite(a)) return SPRITE_SIZES.adult.w / 2;
    if (a <= SPRITE_CHILD_MAX_AGE) return SPRITE_SIZES.child.w / 2;
    if (a <= SPRITE_TEEN_MAX_AGE) return SPRITE_SIZES.teen.w / 2;
    return SPRITE_SIZES.adult.w / 2;
  }

  /* ── 1. 작은 유틸 ─────────────────────────────────────────────── */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // mulberry32: 시드를 주면 같은 난수열 → 테스트 재현 가능
  function makeRng(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
      t = (t ^ (t + Math.imul(t ^ (t >>> 7), t | 61))) >>> 0;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rint(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
  function chance(rng, p) { return rng() < p; }

  // 국민 한 사람의 산책 상태. 속도는 나이대에 따라 다르고 ±15% 개인차를 둔다.
  function newWalker(rng, age) {
    const base = age < TEEN_FROM ? WALK.CHILD_SPEED : age >= RETIRE_AGE ? WALK.ELDER_SPEED : WALK.ADULT_SPEED;
    return {
      state: 'idle', t: 0, speed: base * (0.85 + rng() * 0.3),
      dirX: 0, dirY: 1, target: null, partner: null,
      blocked: 0, picks: 0, steps: 0, inPlace: true
    };
  }

  function pickWeighted(rng, pairs) {
    let total = 0;
    for (const p of pairs) total += p[1];
    let r = rng() * total;
    for (const p of pairs) { r -= p[1]; if (r < 0) return p[0]; }
    return pairs[pairs.length - 1][0];
  }
  function shuffle(rng, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function avg(arr) {
    if (!arr.length) return 0;
    let s = 0;
    for (const v of arr) s += v;
    return s / arr.length;
  }
  function idHex(n) { return '0x' + n.toString(16).toUpperCase().padStart(4, '0'); }
  function stageOf(age) {
    return age < TEEN_FROM ? '아동' : age < ADULT_AGE ? '청소년' : age < RETIRE_AGE ? '성인' : '노년';
  }
  function fmtMoney(w) {
    const v = Math.round(w);
    if (Math.abs(v) >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, '') + '억원';
    return v.toLocaleString() + '만원';
  }

  /* ── 2. 유전 공식(패들렛 규칙) ───────────────────────────────── */
  /** IQ = (부모 평균) + (어머니 쪽 +5) + (랜덤 -10 ~ +10), 50~180 클램프 */
  function inheritIQ(fatherIQ, motherIQ, delta) {
    const mean = (Number(fatherIQ) + Number(motherIQ)) / 2;
    const d = clamp(Number(delta == null ? 0 : delta), -10, 10);
    return clamp(Math.round(mean + 5 + d), IQ_MIN, IQ_MAX);
  }

  /** 건강 = (조부모 세대 평균) + (랜덤 -10 ~ +10), 조부모 기록 없으면 부모 평균, 0~100 클램프 */
  function inheritHealth(grandHealths, parentHealths, delta) {
    const src = (grandHealths && grandHealths.length) ? grandHealths : (parentHealths || []);
    const d = clamp(Number(delta == null ? 0 : delta), -10, 10);
    return clamp(Math.round(avg(src) + d), 0, 100);
  }

  function rollSex(rng) { return pickWeighted(rng, SEX_WEIGHT); }

  /* ── 3. 친족·궁합 판정 ───────────────────────────────────────── */
  function isKin(a, b, byId) {
    if (!a || !b) return false;
    if (a.id === b.id) return true;
    const ap = a.parents || [], bp = b.parents || [];
    if (ap.indexOf(b.id) >= 0 || bp.indexOf(a.id) >= 0) return true;      // 부모·자식
    for (const p of ap) if (bp.indexOf(p) >= 0) return true;              // 형제
    // 조부모–손자
    for (const pid of ap) {
      const p = byId && byId[pid];
      if (p && (p.parents || []).indexOf(b.id) >= 0) return true;
    }
    for (const pid of bp) {
      const p = byId && byId[pid];
      if (p && (p.parents || []).indexOf(a.id) >= 0) return true;
    }
    return false;
  }

  /** 한 사람이 받아들이는 상대 성별 집합 */
  function willingGenders(person) {
    const own = person.gender;
    if (person.orientation === 'bi') return {male: true, female: true, nonbinary: true};
    if (person.orientation === 'ace') return {};
    if (person.orientation === 'homo') {
      const o = {}; o[own] = true; return o;
    }
    // 이성애: 자기 정체성의 반대. 논바이너리는 이성애 대상에서 제외
    if (own === 'male') return {female: true};
    if (own === 'female') return {male: true};
    return {};
  }

  /** 특정 성별·취향 조합이 상대 성별을 받아들이는지(결혼 시점 검증에 쓴다) */
  function acceptedBy(orientation, ownGender, partnerGender) {
    const w = willingGenders({gender: ownGender, orientation: orientation});
    return !!w[partnerGender];
  }

  function compatible(a, b, byId) {
    if (!a || !b || !a.alive || !b.alive) return false;
    if (a.spouse || b.spouse) return false;
    return pairEligible(a, b, byId);
  }

  /** 결혼 상대 조건(나이·근친·성별/취향 궁합)만 본다. 이미 결혼한 커플 검증에도 쓴다. */
  function pairEligible(a, b, byId) {
    if (!a || !b || a.id === b.id) return false;
    if (a.age < 18 || b.age < 18) return false;
    if (Math.abs(a.age - b.age) > COUPLE_AGE_GAP) return false;
    if (isKin(a, b, byId)) return false;
    if (a.orientation === 'ace' || b.orientation === 'ace') return false;
    const aw = willingGenders(a), bw = willingGenders(b);
    return !!(aw[b.gender] && bw[a.gender]);
  }

  /* ── 4. 시뮬레이션 ───────────────────────────────────────────── */
  function Sim(opts) {
    opts = opts || {};
    this.max = opts.max || MAX_POPULATION;
    this.width = opts.width || 500;
    this.height = opts.height || 500;
    this.tile = opts.tile || 32;
    this.tileAt = opts.tileAt || function () { return 0; };
    this.passable = opts.passable || function () { return true; };
    // 걸을 수 있는 칸(강·바다·산 제외). 넘기지 않으면 passable만 본다.
    this.walkable = opts.walkable || opts.passable || function () { return true; };
    this.motion = opts.motion !== false;   // false면 이동 시뮬레이션을 끈다(표 전용)
    this.seed = opts.seed == null ? 20261201 : opts.seed;
    this.rng = makeRng(opts.seed == null ? 20261201 : opts.seed);
    this.year = 0;
    this.serial = 0;
    this.citizens = [];      // 사망자 포함 전체(가계 보존)
    this.byId = Object.create(null);
    this.aliveArr = [];
    this.aliveCount = 0;
    this.clanCount = Object.create(null);
    this.log = [];           // 연대기(최근 것 유지)
    this.autoImmigration = false;
    this.stats = {
      immigrated: 0, born: 0, married: 0, divorced: 0,
      illnessDeath: 0, oldAgeDeath: 0, transitioned: 0, promoted: 0, retired: 0
    };
    this.spawnPoints = null;
    this.clanSerial = Object.create(null);
  }

  /* 4-1. 스폰 지점: 부두·항구·공항(시설) 우선, 도로, 그다음 땅 */
  Sim.prototype.buildSpawnPoints = function () {
    if (this.spawnPoints) return this.spawnPoints;
    const T = this.tile, w = this.width, h = this.height;
    const facility = [], road = [], land = [];
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const code = this.tileAt((tx + 0.5) * T, (ty + 0.5) * T);
        const x = (tx + 0.5) * T, y = (ty + 0.5) * T;
        if (code === 5 || code === 6 || code === 51) facility.push([x, y]);
        else if (code === 8 || code === 81 || code === 82) road.push([x, y]);
        else if (code === 0) land.push([x, y]);
      }
    }
    const trim = (arr) => {
      if (arr.length <= 4000) return arr;
      const step = Math.ceil(arr.length / 4000), out = [];
      for (let i = 0; i < arr.length; i += step) out.push(arr[i]);
      return out;
    };
    this.buckets = {facility: trim(facility), road: trim(road), land: trim(land)};
    let pts = this.buckets.facility.length ? this.buckets.facility
      : this.buckets.road.length ? this.buckets.road : this.buckets.land;
    if (!pts.length) pts = [[w * T / 2, h * T / 2]];
    this.spawnPoints = pts;
    return pts;
  };

  Sim.prototype.pickSpawn = function () {
    this.buildSpawnPoints();
    const b = this.buckets, r = this.rng();
    // 동네(구역)가 정해져 있으면 그 안에서 스폰한다 — 사람이 모여 사는 곳
    if (this.spawnArea) {
      const area = this.spawnArea;
      for (let i = 0; i < 24; i++) {
        const ang = this.rng() * Math.PI * 2, d = Math.sqrt(this.rng()) * area.r;
        const x = area.x + Math.cos(ang) * d, y = area.y + Math.sin(ang) * d;
        if (this.canStand(x, y)) return [x, y];
      }
    }
    if (b.facility.length && r < 0.6) return pick(this.rng, b.facility);
    if (b.road.length && r < 0.92) return pick(this.rng, b.road);
    if (b.land.length) return pick(this.rng, b.land);
    return pick(this.rng, this.spawnPoints);
  };

  // 이주민이 도착할 동네를 정한다(반경 px). null이면 맵 전체에서 스폰.
  Sim.prototype.setSpawnArea = function (center, radius) {
    if (!center) { this.spawnArea = null; return null; }
    this.spawnArea = {x: center[0], y: center[1], r: Math.max(this.tile * 2, radius || this.tile * 16)};
    return this.spawnArea;
  };

  Sim.prototype.districtAt = function (x, y) {
    const secW = Math.max(1, this.width / 8), secH = Math.max(1, this.height / 8);
    const sx = clamp(Math.floor(x / this.tile / secW), 0, 7);
    const sy = clamp(Math.floor(y / this.tile / secH), 0, 7);
    return DISTRICTS[sy * 8 + sx];
  };

  Sim.prototype.clanFor = function (district, surname) {
    const base = district + ' ' + surname;
    const n = this.clanSerial[base] || 0;
    this.clanSerial[base] = n + 1;
    return n === 0 ? base : base + '_' + String(n).padStart(2, '0');
  };

  Sim.prototype.freeSpot = function (cx, cy, radius) {
    const T = this.tile, r = radius == null ? T * 1.5 : radius;
    for (let i = 0; i < 8; i++) {
      const x = cx + (this.rng() * 2 - 1) * r;
      const y = cy + (this.rng() * 2 - 1) * r;
      if (x > T && y > T && x < this.width * T - T && y < this.height * T - T && this.walkable(x, y)) return [x, y];
    }
    return [cx, cy];
  };

  Sim.prototype.note = function (c, type, text, raw, chronText) {
    const line = (raw || !c) ? text : (c.clanShort + ' ' + c.given + '님이 ' + text);
    const evt = {year: this.year, type: type, text: line, id: c ? c.id : null};
    if (c) {
      c.chron.push({year: this.year, type: type, text: chronText || text});
      if (c.chron.length > 80) c.chron.shift();
    }
    this.log.push(evt);
    if (this.log.length > 3000) this.log.splice(0, this.log.length - 3000);
    return evt;
  };

  Sim.prototype.makeCitizen = function (spec) {
    spec = spec || {};
    const rng = this.rng;
    const id = idHex(++this.serial);
    const sex = spec.sex || rollSex(rng);
    const givenPool = sex === 'female' ? GIVEN_FEMALE : GIVEN_MALE;
    const given = spec.given || pick(rng, givenPool);
    const origin = spec.origin || this.districtAt(spec.x || this.width * this.tile / 2, spec.y || this.height * this.tile / 2);
    const surname = spec.surname || pickWeighted(rng, SURNAME_WEIGHT);
    const clan = spec.clan || this.clanFor(origin, surname);
    const age = spec.age == null ? rint(rng, 18, 45) : spec.age;
    const c = {
      id: id,
      index: this.serial,
      given: given,
      sex: sex,
      gender: sex === 'none' ? 'nonbinary' : sex,
      trans: false,
      disabled: sex === 'none',
      orientation: 'hetero',
      clan: clan,
      clanShort: clan,
      origin: origin,
      age: age,
      birthYear: this.year - age,
      residenceYears: spec.immigrant === false ? age : (spec.residenceYears == null ? 0 : spec.residenceYears),
      iq: spec.iq == null ? clamp(Math.round(100 + (rng() + rng() + rng() - 1.5) * 26), 60, 160) : spec.iq,
      health: spec.health == null ? rint(rng, 55, 95) : spec.health,
      status: 'citizen',
      subclass: '시민',
      job: null,
      retired: false,
      wealth: 0,
      citizenship: spec.citizenship !== false,
      student: false,
      criminal: false,
      taxYears: 0,
      taxGap: 0,
      politics: null,
      aptitude: spec.aptitude || pickWeighted(rng, APTITUDE_WEIGHT),
      parents: spec.parents || [],
      spouse: null,
      spouseStatus: 'single',
      children: [],
      alive: true,
      deathYear: null,
      deathCause: null,
      lastSpouse: null,
      chron: [],
      look: {
        skin: pick(rng, SKINS),
        hair: pick(rng, HAIRS),
        shirt: pick(rng, SHIRTS),
        pants: pick(rng, PANTS)
      },
      x: 0, y: 0,
      dir: 'down', phase: 0, moving: false,
      walk: newWalker(rng, age)
    };
    const base = (spec.x != null && spec.y != null) ? [spec.x, spec.y] : this.pickSpawn();
    const jitter = spec.jitter == null ? this.tile * 0.45 : spec.jitter;
    const spot = this.freeSpot(base[0], base[1], jitter);
    c.x = Math.round(spot[0]);
    c.y = Math.round(spot[1]);

    if (age >= TEEN_FROM && age <= TEEN_TO) this.settleIdentity(c, true);
    if (age >= ADULT_AGE) {
      this.enterAdulthood(c);
    }
    this.updateClass(c);
    this.citizens.push(c);
    this.byId[c.id] = c;
    return c;
  };

  /* 4-2. 이주민 */
  Sim.prototype.spawnImmigrant = function () {
    const rng = this.rng;
    const sp = this.pickSpawn();
    const district = this.districtAt(sp[0], sp[1]);
    const r = rng();
    const age = r < 0.70 ? rint(rng, 18, 45) : r < 0.90 ? rint(rng, 46, 62) : rint(rng, 13, 17);
    const c = this.makeCitizen({x: sp[0], y: sp[1], age: age, origin: district, immigrant: true});
    this.note(c, '이주', '이주해 왔습니다 (' + c.origin + ' 출신 · ' + c.age + '세)');
    this.stats.immigrated++;
    this.refreshCounts();
    return c;
  };

  Sim.prototype.addImmigrants = function (n) {
    let added = 0;
    const want = Math.max(0, Math.floor(n || 0));
    for (let i = 0; i < want; i++) {
      if (this.aliveCount >= this.max) break;
      this.spawnImmigrant();
      added++;
    }
    return {requested: want, added: added, blocked: want - added, alive: this.aliveCount, cap: this.max};
  };

  /* 4-3. 정체성·성인 진입 */
  Sim.prototype.settleIdentity = function (c, silent) {
    const rng = this.rng;
    // 청소년기 트랜스젠더 전환
    if (!c.trans && c.sex !== 'none' && chance(rng, 0.015)) {
      c.trans = true;
      c.gender = c.sex === 'male' ? 'female' : 'male';
      this.stats.transitioned++;
      if (!silent) this.note(c, '정체성', '정체성 변화 → ' + GENDER_LABEL[c.gender] + ' (트랜스젠더)');
    }
    if (c.orientation === 'hetero' && chance(rng, 0.02)) {
      const next = pick(rng, ['homo', 'bi', 'ace', 'homo', 'bi']);
      const before = ORIENT_LABEL[c.orientation];
      c.orientation = next;
      this.stats.transitioned++;
      if (!silent) this.note(c, '정체성', '성적 취향 변화 (' + before + ' → ' + ORIENT_LABEL[next] + ')');    }
  };

  Sim.prototype.enterAdulthood = function (c) {
    if (c.student) return;
    if (c.age >= 18 && c.age <= 22 && chance(this.rng, 0.18)) {
      c.student = true;
      c.subclass = '시민';
      return;
    }
    this.hire(c);
  };

  Sim.prototype.maxTierForIQ = function (iq) {
    if (iq >= 130) return 1;
    if (iq >= 115) return 2;
    if (iq >= 98) return 3;
    if (iq >= 82) return 4;
    return 5;
  };

  Sim.prototype.hire = function (c) {
    const rng = this.rng;
    const code = chance(rng, 0.03) ? pick(rng, JOB_CODES) : c.aptitude;
    const ceiling = this.maxTierForIQ(c.iq);
    let tier = clamp(5 + Math.floor((100 - c.iq) / 12) + rint(rng, 0, 1), 1, 5);
    // IQ 상한(ceiling)보다 높은 자리로 바로 가지는 않는다(한 급 낮게 시작 → 승진 여지)
    if (tier > ceiling + 1) tier = ceiling + 1;
    tier = clamp(tier, 1, 5);
    c.job = {code: code, tier: tier, title: JOBS[code].titles[5 - tier], since: this.year};
    if (c.wealth === 0) c.wealth = rint(rng, 200, 2600) + (5 - tier) * 1800;
    if (!c.politics) {
      c.politics = pickWeighted(rng, [
        ['진보', Math.max(4, 34 + (5 - tier) * 4)],
        ['중도', 33],
        ['보수', Math.max(4, 33 - (5 - tier) * 3)]
      ]);
    }
    this.updateClass(c);
  };

  Sim.prototype.updateClass = function (c) {
    if (!c.alive) return;
    if (c.age < 18) { c.status = 'minor'; c.subclass = '미성년'; return; }
    const bad = c.criminal || (c.job && c.job.code === 'S&U');
    if (!bad && ((c.job && c.job.tier === 1 && c.job.code === 'G&L') || c.wealth >= MEGA_WEALTH)) {
      c.status = 'upper'; c.subclass = '고위층';
    } else if (!bad && c.citizenship && c.residenceYears >= 5 && c.taxYears >= 5 && c.taxGap === 0) {
      c.status = 'commoner';
      c.subclass = ((c.job && c.job.tier <= 2) || c.wealth >= 100000) ? '고등인민' : '보통인민';
    } else {
      c.status = 'citizen'; c.subclass = '시민';
    }
  };

  /* 4-4. 연도 진행 */
  Sim.prototype.refreshCounts = function () {
    const alive = [];
    for (let i = 0; i < this.citizens.length; i++) if (this.citizens[i].alive) alive.push(this.citizens[i]);
    this.aliveArr = alive;
    this.aliveCount = alive.length;
  };

  Sim.prototype.aliveList = function () {
    if (!this.aliveArr.length && this.aliveCount) this.refreshCounts();
    return this.aliveArr;
  };

  Sim.prototype.advanceYear = function () {
    const y = ++this.year;
    const rng = this.rng;
    const alive = this.aliveList().slice();

    // 1) 나이 +1, 거주 연수 +1 (성장 단계·계급 재판정)
    for (let i = 0; i < alive.length; i++) {
      alive[i].age++;
      alive[i].residenceYears++;
      this.updateClass(alive[i]);
    }

    // 2) 청소년기 성정체성·성적 취향 변화
    for (let i = 0; i < alive.length; i++) {
      const c = alive[i];
      if (c.age >= TEEN_FROM && c.age <= TEEN_TO) this.settleIdentity(c, false);
    }

    // 3) 성인: 취업·승진·세금·은퇴·계급
    for (let i = 0; i < alive.length; i++) if (alive[i].alive) this.workYear(alive[i]);

    // 4) 건강 악화·질병(병사)
    for (let i = 0; i < alive.length; i++) if (alive[i].alive) this.healthYear(alive[i]);

    // 5) 노화 사망
    for (let i = 0; i < alive.length; i++) if (alive[i].alive) this.oldAgeYear(alive[i]);

    // 6) 결혼 → 7) 이혼 → 8) 출생
    this.marryYear();
    this.divorceYear();
    this.birthYear();

    // 9) 자동 이주
    if (this.autoImmigration && this.aliveCount < this.max) {
      const n = Math.min(this.max - this.aliveCount, rint(rng, 1, 3));
      if (n > 0) this.addImmigrants(n);
    }

    this.refreshCounts();
    return {
      year: y, alive: this.aliveCount, cap: this.max,
      born: this.stats.born, immigrated: this.stats.immigrated, married: this.stats.married,
      divorced: this.stats.divorced, illnessDeath: this.stats.illnessDeath, oldAgeDeath: this.stats.oldAgeDeath
    };
  };

  Sim.prototype.workYear = function (c) {
    const rng = this.rng;
    if (c.student && c.age >= 23) { c.student = false; this.hire(c); }
    if (!c.job && !c.retired && !c.student && c.age >= ADULT_AGE) this.hire(c);

    if (c.job) {
      const income = INCOME[c.job.tier] || 2000;
      c.wealth += Math.round(income * (0.75 + rng() * 0.5));
      c.wealth -= rint(rng, 600, 1400);           // 생활비
      if (c.wealth < 0) c.wealth = 0;
      c.taxYears++;
      c.taxGap = 0;
      if (c.job.code === 'S&U' && !c.criminal && chance(rng, 0.05)) c.criminal = true;

      // 승진: IQ 상한까지만
      const ceiling = this.maxTierForIQ(c.iq);
      if (c.job.tier > ceiling && chance(rng, 0.09 + (c.iq - 100) / 900)) {
        c.job.tier--;
        c.job.title = JOBS[c.job.code].titles[5 - c.job.tier];
        this.stats.promoted++;
        if (c.job.tier === 1) this.note(c, '승진', '1급 ' + c.job.title + ' 승진');
      }
      if (c.age >= RETIRE_AGE) this.retire(c);
    } else if (c.retired) {
      c.wealth += 400; // 연금
      if (chance(rng, 0.06)) c.criminal = false; // 오래된 전과 소멸
    } else if (c.student) {
      c.wealth -= 200;
      if (c.wealth < 0) c.wealth = 0;
      c.taxGap++;
    }
    this.updateClass(c);
  };

  Sim.prototype.retire = function (c) {
    c.retired = true;
    c.job = null;
    this.stats.retired++;
    this.note(c, '은퇴', c.age + '세에 은퇴했습니다');
  };

  Sim.prototype.healthYear = function (c) {
    const rng = this.rng;
    const age = c.age;
    // 기저 쇠약은 완만하고, 50세 이후 가속한다.
    let decline = 0.12 + (age >= 50 ? (age - 50) * 0.022 : 0);
    const ill = 0.012 + (age >= 55 ? (age - 55) * 0.0022 : 0) + (c.health < 45 ? 0.02 : 0);
    // 중병: 걸리면 목숨을 옮길 수 있는 급성 질병
    const severe = 0.004 + (age >= 55 ? (age - 55) * 0.0007 : 0);
    if (chance(rng, severe)) {
      const sev = rint(rng, 12, 26) + (age >= 60 ? rint(rng, 0, 10) : 0);
      c.health -= sev;
      this.note(c, '중병', '중병으로 건강이 ' + sev + ' 떨어졌습니다');
      if (c.health <= 0 || (c.health < 20 && chance(rng, 0.4))) { this.kill(c, '병사'); return; }
    }
    if (chance(rng, ill)) {
      const sev = rint(rng, 2, 11) + (age >= 60 ? rint(rng, 0, 6) : 0);
      c.health -= sev;
      this.note(c, '질병', '질병으로 건강이 ' + sev + ' 떨어졌습니다');
      if (c.health <= 0) { this.kill(c, '병사'); return; }
      if (c.health < 12 && chance(rng, 0.3)) { this.kill(c, '병사'); return; }
    }
    // 젊은 층은 회복력이 있어 건강이 천천히 돌아온다.
    if (age < 40 && c.health < 96 && chance(rng, 0.5)) c.health += 0.8;
    c.health = clamp(c.health - decline + (rng() * 2 - 1), 0, 100);
    if (c.health <= 0) { this.kill(c, '병사'); return; }
    if (c.health < 8 && chance(rng, 0.15)) this.kill(c, '병사');
  };

  Sim.prototype.oldAgeYear = function (c) {
    if (c.age < RETIRE_AGE) return;
    if (c.age >= AGE_CAP) { this.kill(c, '노화'); return; }
    const rng = this.rng;
    let p = Math.pow(c.age - 66, 2) * 0.00075;          // 70세 ~1%, 80세 ~15%, 90세 ~43%, 95세 ~63%
    p *= 1 + (100 - c.health) / 150;                      // 건강이 나쁠수록 가중
    if (chance(rng, Math.min(0.95, p))) this.kill(c, '노화');
  };

  Sim.prototype.kill = function (c, cause) {
    if (!c.alive) return;
    c.alive = false;
    c.deathYear = this.year;
    c.deathCause = cause;
    c.health = clamp(c.health, 0, 100);
    if (cause === '병사') this.stats.illnessDeath++; else this.stats.oldAgeDeath++;
    const sp = c.spouse ? this.byId[c.spouse] : null;
    if (sp && sp.alive) {
      sp.spouse = null;
      sp.spouseStatus = 'widowed';
      sp.lastSpouse = c.id;
      this.note(sp, '사별', '배우자 ' + c.clanShort + ' ' + c.given + '님과 사별했습니다');
    }
    if (sp) {
      c.lastSpouse = sp.id;
      c.spouse = null;
      c.spouseStatus = 'widowed';
    }
    this.note(c, cause === '병사' ? '병사' : '노화', c.age + '세에 ' + (cause === '병사' ? '병사했습니다' : '노화로 사망했습니다'));
  };

  Sim.prototype.couples = function () {
    const out = [];
    const alive = this.aliveList();
    for (let i = 0; i < alive.length; i++) {
      const c = alive[i];
      if (!c.spouse) continue;
      if (c.id < c.spouse) {
        const p = this.byId[c.spouse];
        if (p && p.alive && p.spouse === c.id) out.push([c, p]);
      }
    }
    return out;
  };

  Sim.prototype.marryYear = function () {
    const rng = this.rng;
    const singles = [];
    const alive = this.aliveList();
    for (let i = 0; i < alive.length; i++) {
      const c = alive[i];
      if (c.age < 18 || c.spouse || c.orientation === 'ace' || c.sex === 'none') continue;
      if (c.age < ADULT_AGE && !chance(rng, 0.5)) continue;
      singles.push(c);
    }
    shuffle(rng, singles);
    const married = Object.create(null);
    for (let i = 0; i < singles.length; i++) {
      const a = singles[i];
      if (married[a.id] || a.spouse) continue;
      if (!chance(rng, 0.30)) continue;
      const tries = Math.min(48, singles.length);
      for (let t = 0; t < tries; t++) {
        const b = singles[Math.floor(rng() * singles.length)];
        if (married[b.id] || b.spouse || b.id === a.id) continue;
        if (!compatible(a, b, this.byId)) continue;
        this.marry(a, b);
        married[a.id] = married[b.id] = 1;
        break;
      }
    }
  };

  Sim.prototype.marry = function (a, b) {
    a.spouse = b.id; b.spouse = a.id;
    a.spouseStatus = b.spouseStatus = 'married';
    // 결혼 시점의 나이·정체성을 남겨 둔다(이후 변화와 구분해 검증할 수 있게)
    a.marriedYear = b.marriedYear = this.year;
    a.marriage = {year: this.year, spouse: b.id, age: a.age, gender: a.gender, orientation: a.orientation};
    b.marriage = {year: this.year, spouse: a.id, age: b.age, gender: b.gender, orientation: b.orientation};
    this.stats.married++;
    this.note(a, '결혼', b.clanShort + ' ' + b.given + '님과 결혼했습니다');
    this.note(b, '결혼', a.clanShort + ' ' + a.given + '님과 결혼했습니다');
  };

  Sim.prototype.divorceYear = function () {
    const rng = this.rng;
    const pairs = this.couples();
    for (let i = 0; i < pairs.length; i++) {
      const a = pairs[i][0], b = pairs[i][1];
      let p = 0.008;
      if (a.wealth + b.wealth < 3000) p += 0.006;
      if (!a.children.length) p += 0.005;
      if (a.health < 40 || b.health < 40) p += 0.004;
      if (Math.abs(a.age - b.age) > 10) p += 0.003;
      if (!chance(rng, p)) continue;
      const sum = a.wealth + b.wealth;
      a.wealth = b.wealth = Math.round(sum / 2);
      a.spouse = null; b.spouse = null;
      a.spouseStatus = b.spouseStatus = 'divorced';
      this.stats.divorced++;
      this.note(a, '이혼', b.clanShort + ' ' + b.given + '님과 이혼했습니다');
      this.note(b, '이혼', a.clanShort + ' ' + a.given + '님과 이혼했습니다');
      this.updateClass(a); this.updateClass(b);
    }
  };

  Sim.prototype.birthYear = function () {
    const rng = this.rng;
    const pairs = this.couples();
    shuffle(rng, pairs);
    for (let i = 0; i < pairs.length; i++) {
      if (this.aliveCount + 1 > this.max) break;
      const a = pairs[i][0], b = pairs[i][1];
      const mother = a.sex === 'female' ? a : (b.sex === 'female' ? b : null);
      if (!mother) continue;                       // 동성 커플은 출산 대상 아님
      const father = mother === a ? b : a;
      if (mother.marriedYear != null && this.year - mother.marriedYear < 1) continue; // 결혼 첫해에는 출산하지 않음
      if (mother.age < FERTILE_MIN || mother.age > FERTILE_MAX) continue;
      let p = 0.28 - Math.min(mother.children.length, 4) * 0.03;
      if (mother.age > 38) p -= 0.05;
      if (p < 0.05) p = 0.05;
      if (!chance(rng, p)) continue;
      this.bear(father, mother);
    }
  };

  Sim.prototype.bear = function (father, mother) {
    if (this.aliveCount + 1 > this.max) return null;
    const rng = this.rng;
    const grand = [];
    for (const pid of father.parents) { const p = this.byId[pid]; if (p) grand.push(p.health); }
    for (const pid of mother.parents) { const p = this.byId[pid]; if (p) grand.push(p.health); }
    const child = this.makeCitizen({
      x: mother.x, y: mother.y, age: 0, immigrant: false, residenceYears: 0,
      clan: father.clan, origin: father.origin,
      parents: [father.id, mother.id],
      iq: inheritIQ(father.iq, mother.iq, rint(rng, -10, 10)),
      health: inheritHealth(grand, [father.health, mother.health], rint(rng, -10, 10)),
      jitter: this.tile * 1.2
    });
    father.children.push(child.id);
    mother.children.push(child.id);
    this.stats.born++;
    this.note(child, '출생',
      child.clanShort + ' ' + child.given + '님이 ' + father.clanShort + ' ' + father.given + '·' + mother.given + ' 부부의 자녀로 태어났습니다',
      true, father.clanShort + ' ' + father.given + '·' + mother.given + ' 부부의 자녀로 태어났습니다');
    this.refreshCounts();
    return child;
  };

  /* 4-5. 조회 API */
  Sim.prototype.summary = function () {
    return {
      year: this.year, alive: this.aliveCount, cap: this.max,
      autoImmigration: this.autoImmigration,
      stats: Object.assign({}, this.stats),
      deaths: this.stats.illnessDeath + this.stats.oldAgeDeath
    };
  };

  Sim.prototype.publicRow = function (c) {
    return {
      id: c.id, name: c.clanShort + ' ' + c.given, given: c.given, clan: c.clan,
      age: c.age, alive: c.alive,
      status: c.subclass,
      job: c.job ? c.job.code + ' ' + c.job.title : (c.retired ? '은퇴' : (c.student ? '유학생' : '무직')),
      sex: SEX_LABEL[c.sex], orient: ORIENT_LABEL[c.orientation]
    };
  };

  Sim.prototype.list = function (opts) {
    opts = opts || {};
    const q = (opts.query || '').trim().toLowerCase();
    const filter = opts.filter || 'alive';
    const limit = opts.limit || 200;
    const out = [];
    for (let i = 0; i < this.citizens.length; i++) {
      const c = this.citizens[i];
      if (filter === 'alive' && !c.alive) continue;
      if (filter === 'dead' && c.alive) continue;
      if (q) {
        const hay = (c.id + ' ' + c.clan + ' ' + c.given + ' ' + c.clanShort + ' ' + c.origin).toLowerCase();
        if (hay.indexOf(q) < 0) continue;
      }
      out.push(c);
    }
    out.sort(function (a, b) {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (!a.alive && !b.alive) return (b.deathYear || 0) - (a.deathYear || 0);
      return b.age - a.age;
    });
    const total = out.length;
    return {total: total, rows: out.slice(0, limit).map(this.publicRow, this)};
  };

  Sim.prototype.detail = function (id) {
    const c = this.byId[id];
    if (!c) return null;
    const rel = (list) => list.map((pid) => {
      const p = this.byId[pid];
      return p ? {id: p.id, name: p.clanShort + ' ' + p.given, alive: p.alive} : {id: pid, name: '(기록 없음)', alive: false};
    });
    const spouse = c.spouse ? this.byId[c.spouse] : (c.lastSpouse ? this.byId[c.lastSpouse] : null);
    const stage = c.age < TEEN_FROM ? '아동' : c.age < ADULT_AGE ? '청소년' : c.age < RETIRE_AGE ? '성인' : '노년';
    return {
      id: c.id, name: c.clanShort + ' ' + c.given, clan: c.clan, given: c.given,
      sex: SEX_LABEL[c.sex],
      gender: (c.trans ? '트랜스' : '') + GENDER_LABEL[c.gender],
      orient: ORIENT_LABEL[c.orientation],
      age: c.age, stage: stage, birthYear: c.birthYear,
      iq: Math.round(c.iq), health: Math.round(c.health),
      status: STATUS_LABEL[c.status] || c.status, subclass: c.subclass,
      job: c.job ? (JOBS[c.job.code].label + ' · ' + c.job.title + ' (' + c.job.code + ' ' + c.job.tier + '급)') : (c.retired ? '은퇴' : (c.student ? '유학생' : '무직')),
      wealth: fmtMoney(c.wealth), wealthRaw: Math.round(c.wealth),
      residenceYears: c.residenceYears, citizenship: c.citizenship,
      taxYears: c.taxYears, politics: c.politics || '미정',
      origin: c.origin, disabled: c.disabled, criminal: c.criminal,
      parents: rel(c.parents), spouse: spouse ? Object.assign({status: c.spouseStatus === 'married' ? '배우자' : (c.spouseStatus === 'widowed' ? '사별한 배우자' : '이혼한 배우자')}, {id: spouse.id, name: spouse.clanShort + ' ' + spouse.given, alive: spouse.alive}) : null,
      children: rel(c.children),
      spouseStatus: {single: '미혼', married: '기혼', divorced: '이혼', widowed: '사별'}[c.spouseStatus] || c.spouseStatus,
      alive: c.alive, deathYear: c.deathYear, deathCause: c.deathCause,
      chron: c.chron.slice(-14).reverse(),
      x: Math.round(c.x), y: Math.round(c.y)
    };
  };

  /* ── 4-5-b. 표(people_gen)용 행 데이터 ────────────────────────── */
  Sim.prototype.tableRow = function (c) {
    const spouse = c.spouse ? this.byId[c.spouse] : null;
    return {
      id: c.id, index: c.index, name: c.clanShort + ' ' + c.given, clan: c.clan, given: c.given,
      age: c.age, stage: stageOf(c.age),
      sex: SEX_LABEL[c.sex], sexKey: c.sex,
      gender: (c.trans ? '트랜스 ' : '') + GENDER_LABEL[c.gender], orient: ORIENT_LABEL[c.orientation],
      statusKey: c.status, status: c.subclass,
      job: c.job ? (JOBS[c.job.code].label + ' · ' + c.job.title) : (c.retired ? '은퇴' : (c.student ? '유학생' : '무직')),
      jobCode: c.job ? c.job.code : '', jobTier: c.job ? c.job.tier : 0,
      iq: Math.round(c.iq), health: Math.round(c.health),
      wealth: Math.round(c.wealth), wealthText: fmtMoney(c.wealth),
      residence: c.residenceYears, origin: c.origin,
      spouse: spouse ? spouse.clanShort + ' ' + spouse.given : '', spouseId: c.spouse || '',
      children: c.children.length,
      marriage: { single: '미혼', married: '기혼', divorced: '이혼', widowed: '사별' }[c.spouseStatus] || '미혼',
      alive: c.alive,
      state: c.alive ? '생존' : (c.deathCause === '병사' ? '병사' : '노화 사망'),
      deathYear: c.deathYear, deathCause: c.deathCause,
      activity: this.activityOf(c)
    };
  };

  const SORTS = {
    id: (a, b) => a.index - b.index,
    name: (a, b) => (a.clan + a.given).localeCompare(b.clan + b.given),
    age: (a, b) => a.age - b.age,
    iq: (a, b) => a.iq - b.iq,
    health: (a, b) => a.health - b.health,
    wealth: (a, b) => a.wealth - b.wealth,
    residence: (a, b) => a.residence - b.residence,
    children: (a, b) => a.children - b.children
  };

  Sim.prototype.tableRows = function (opts) {
    opts = opts || {};
    const q = String(opts.query || '').trim().toLowerCase();
    const aliveFilter = opts.alive || 'alive';
    const status = opts.status || 'all';
    const sex = opts.sex || 'all';
    const rows = [];
    for (let i = 0; i < this.citizens.length; i++) {
      const c = this.citizens[i];
      if (c.departed) continue;
      if (aliveFilter === 'alive' && !c.alive) continue;
      if (aliveFilter === 'dead' && c.alive) continue;
      if (status !== 'all' && c.status !== status) continue;
      if (sex !== 'all' && c.sex !== sex) continue;
      if (q) {
        const hay = (c.id + ' ' + c.clan + ' ' + c.given + ' ' + (c.job ? JOBS[c.job.code].label + ' ' + c.job.title : '')).toLowerCase();
        if (hay.indexOf(q) < 0) continue;
      }
      rows.push(this.tableRow(c));
    }
    const cmp = SORTS[opts.sort] || SORTS.id;
    const dir = opts.dir === 'desc' ? -1 : 1;
    rows.sort((a, b) => cmp(a, b) * dir);
    const total = rows.length;
    const offset = Math.max(0, Math.floor(opts.offset || 0));
    const limit = opts.limit == null ? total : Math.max(0, Math.floor(opts.limit));
    return { total: total, offset: offset, rows: rows.slice(offset, offset + limit) };
  };

  Sim.prototype.allRows = function (opts) {
    return this.tableRows(Object.assign({ alive: 'all', status: 'all', sex: 'all', query: '' }, opts || {})).rows;
  };

  const CSV_COLUMNS = [
    ['id', 'ID'], ['name', '가문·이름'], ['age', '나이'], ['stage', '단계'],
    ['sex', '성별'], ['gender', '정체성'], ['orient', '취향'], ['status', '계급'],
    ['job', '직업'], ['jobTier', '직급'], ['iq', 'IQ'], ['health', '건강'],
    ['wealth', '자산(만원)'], ['residence', '거주연수'], ['marriage', '혼인'],
    ['spouse', '배우자'], ['children', '자녀'], ['origin', '출신지'], ['state', '상태'],
    ['deathYear', '사망연도'], ['deathCause', '사망원인']
  ];

  Sim.prototype.toCSV = function (opts) {
    const rows = this.allRows(opts);
    const esc = (v) => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [CSV_COLUMNS.map((c) => c[1]).join(',')];
    for (let i = 0; i < rows.length; i++) {
      lines.push(CSV_COLUMNS.map((c) => esc(rows[i][c[0]])).join(','));
    }
    return lines.join('\n');
  };

  Sim.prototype.toJSON = function (opts) {
    return JSON.stringify({
      year: this.year, alive: this.aliveCount, cap: this.max,
      stats: Object.assign({}, this.stats),
      citizens: this.allRows(opts)
    }, null, 2);
  };

  Sim.prototype.queryVisible = function (x0, y0, x1, y1) {
    const out = [];
    const arr = this.aliveList();
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      if (c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1) out.push(c);
    }
    return out;
  };

  /* 클릭 판정 박스: 나이대 스프라이트 상자(발끝 c.y, 가로 중심 c.x)에 여유(pad)를 더한다. */
  Sim.prototype.hitRect = function (c, pad) {
    const p = pad == null ? 4 : pad;
    const sz = sizeForAge(c.age);
    return {
      x0: c.x - sz.w / 2 - p, y0: c.y - sz.h - p,
      x1: c.x + sz.w / 2 + p, y1: c.y + p
    };
  };

  Sim.prototype.findAt = function (wx, wy, pad) {
    const p = pad == null ? 4 : pad;
    let best = null, bestD = Infinity;
    const arr = this.aliveList();
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      const sz = sizeForAge(c.age);
      if (wx < c.x - sz.w / 2 - p || wx > c.x + sz.w / 2 + p) continue;
      if (wy < c.y - sz.h - p || wy > c.y + p) continue;
      // 상자 안에서 스프라이트 중심에 가장 가까운 사람
      const dx = c.x - wx, dy = (c.y - sz.h / 2) - wy;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  };

  /* ── 4-6. 이동(산책) 시뮬레이션 ───────────────────────────────
   * 프레임마다 Sim.step(dt)를 부르면 국민이 «걷기/쉬기/두리번/이야기»를
   * 오가며 맵을 돌아다닌다. 500명까지도 프레임당 비용이 작도록
   * 목표 선택은 표본 추출, 충돌 회피는 작은 격자로 처리한다. */
  Sim.prototype.terrainCodeAt = function (x, y) {
    try { return this.tileAt(x, y); } catch (e) { return 0; }
  };

  // 이 칸이 «걸을 수 있는» 곳인지(물·산 제외)
  Sim.prototype.canStand = function (x, y) {
    if (!(x >= 0 && y >= 0 && x <= this.width * this.tile && y <= this.height * this.tile)) return false;
    return !!this.walkable(x, y);
  };

  // 목표를 잡을 때 «사람이 다니는» 칸(도로·부두·항구·공항·광장)인지
  Sim.prototype.isStreet = function (x, y) {
    const c = this.terrainCodeAt(x, y);
    return c === 8 || c === 81 || c === 82 || c === 51 || c === 5 || c === 6 || c === 4;
  };

  Sim.prototype.faceRandom = function (c) {
    const a = this.rng() * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    c.walk.dirX = dx; c.walk.dirY = dy;
    c.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
  };

  Sim.prototype.faceTowards = function (c, other) {
    const dx = other.x - c.x, dy = other.y - c.y, len = Math.hypot(dx, dy) || 1;
    c.walk.dirX = dx / len; c.walk.dirY = dy / len;
    c.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
  };

  // 새 목표: 가깝고 걸을 수 있는 곳. 도로 쪽을 선호하고, 가끔 이웃 국민 근처로 간다.
  Sim.prototype.pickWalkTarget = function (c) {
    const rng = this.rng, T = this.tile, w = this.width * T, h = this.height * T;
    if (chance(rng, WALK.GATHER)) {
      const arr = this.aliveList();
      if (arr.length > 1) {
        // «모이는 길»: 이미 쉬고 있는 사람 곁을 우선 고른다(삼삼오오).
        const buddy = this.nearResting(c, T * 18);
        const other = buddy || arr[Math.floor(rng() * arr.length)];
        if (other !== c && Math.abs(other.x - c.x) < T * 18 && Math.abs(other.y - c.y) < T * 18) {
          const spot = this.freeSpot(other.x, other.y, T * 1.4);
          if (this.canStand(spot[0], spot[1])) return [spot[0], spot[1]];
        }
      }
    }
    const wantStreet = chance(rng, WALK.ROAD_BIAS);
    // 도로·시설을 고를 때는 맵 전역의 도로 목록에서 «가까운 곳»을 찾아간다.
    if (wantStreet) {
      this.buildSpawnPoints();
      const b = this.buckets || {facility: [], road: []};
      const pool = (b.facility.length ? b.facility : []).concat(b.road || []);
      if (pool.length) {
        let best = null, bd = Infinity;
        const tries = Math.min(26, pool.length);
        for (let i = 0; i < tries; i++) {
          const p = pool[Math.floor(rng() * pool.length)];
          const d = Math.hypot(p[0] - c.x, p[1] - c.y);
          if (d > T * 1.5 && d < T * 16 && d < bd) { bd = d; best = p; }
        }
        if (best) return [best[0], best[1]];
      }
    }
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 10; i++) {
      const dist = (WALK.TARGET_MIN + rng() * (WALK.TARGET_MAX - WALK.TARGET_MIN)) * T;
      const ang = rng() * Math.PI * 2;
      const x = c.x + Math.cos(ang) * dist, y = c.y + Math.sin(ang) * dist;
      if (x < T || y < T || x > w - T || y > h - T) continue;
      if (!this.canStand(x, y)) continue;
      const street = this.isStreet(x, y);
      const score = (street === wantStreet ? 1.2 : 0) - Math.abs(dist - T * 7) / (T * 9) + rng() * 0.6;
      if (score > bestScore) { bestScore = score; best = [x, y]; }
    }
    if (best) return best;
    // 좁은 맵·막다른 곳: 가까운 반경에서 한 번 더
    for (let r = 1; r <= 4 && !best; r++) {
      for (let i = 0; i < 8; i++) {
        const ang = rng() * Math.PI * 2;
        const x = c.x + Math.cos(ang) * T * r, y = c.y + Math.sin(ang) * T * r;
        if (this.canStand(x, y)) { best = [x, y]; break; }
      }
    }
    return best;
  };

  // 걷기 시작: 목표와 «이번에 걸을 시간»을 정한다. 갈 곳이 없으면 false.
  Sim.prototype.startWalk = function (c) {
    const wk = c.walk || (c.walk = newWalker(this.rng, c.age));
    const target = this.pickWalkTarget(c);
    if (!target) { wk.state = 'rest'; wk.t = 1.5 + this.rng() * 2; return false; }
    wk.target = target;
    wk.state = 'walk';
    wk.picks++;
    const dist = Math.hypot(target[0] - c.x, target[1] - c.y);
    wk.t = clamp(dist / Math.max(6, wk.speed) * (1.2 + this.rng() * 0.7), 1.0, 28);
    return true;
  };

  // 한 번 미는 시도. 걸을 수 있으면 이동하고 true.
  Sim.prototype.tryWalk = function (c, nx, ny, len) {
    const x = c.x + nx * len, y = c.y + ny * len;
    if (!this.canStand(x, y)) return false;
    c.x = x; c.y = y;
    c.dir = Math.abs(nx) > Math.abs(ny) ? (nx < 0 ? 'left' : 'right') : (ny < 0 ? 'up' : 'down');
    c.walk.dirX = nx; c.walk.dirY = ny;
    c.walk.steps++;
    return true;
  };

  // 목표에 닿았(거나 시간이 다 됐)을 때: 쉬기 / 두리번 / 이야기 / 새 목표
  Sim.prototype.arrive = function (c) {
    const wk = c.walk, rng = this.rng;
    wk.target = null;
    if (chance(rng, WALK.CHAT_SEEK)) {
      const other = this.nearResting(c, this.tile * 2.4);
      if (other) {
        wk.state = 'chat'; wk.partner = other.id; wk.t = 1.4 + rng() * 3.0;
        this.faceTowards(c, other);
        return;
      }
    }
    const roll = rng();
    if (roll < WALK.LOOK_P) { wk.state = 'look'; wk.t = 0.6 + rng() * 1.8; this.faceRandom(c); }
    else if (roll < WALK.REST_P) { wk.state = 'rest'; wk.t = 1.8 + rng() * 4.6; this.faceRandom(c); }
    else if (!this.startWalk(c)) { wk.state = 'rest'; wk.t = 1.6 + rng() * 2; }
  };

  // 가까이서 쉬고 있는 국민 찾기(삼삼오오 모임·이야기 상대)
  Sim.prototype.nearResting = function (c, radius) {
    const arr = this.aliveList();
    if (arr.length < 2) return null;
    const tries = Math.min(20, arr.length);
    for (let i = 0; i < tries; i++) {
      const o = arr[Math.floor(this.rng() * arr.length)];
      if (o === c || !o.walk) continue;
      const st = o.walk.state;
      if (st !== 'rest' && st !== 'look' && st !== 'chat' && st !== 'idle') continue;
      if (Math.abs(o.x - c.x) < radius && Math.abs(o.y - c.y) < radius) return o;
    }
    return null;
  };

  Sim.prototype.stepCitizen = function (c, d) {
    const wk = c.walk || (c.walk = newWalker(this.rng, c.age));
    wk.t -= d;
    if (wk.state === 'walk') {
      const target = wk.target;
      if (!target) { if (!this.startWalk(c)) return; }
      else {
        const dx = target[0] - c.x, dy = target[1] - c.y, len = Math.hypot(dx, dy);
        if (len <= WALK.ARRIVE || wk.t <= 0) { this.arrive(c); }
        else {
          const stepLen = Math.min(len, wk.speed * d, WALK.STEP_MAX * Math.max(1, d * 60));
          const nx = dx / len, ny = dy / len;
          let moved = this.tryWalk(c, nx, ny, stepLen);
          if (!moved) {
            // 막혔다: 각도를 조금씩 틀어 «부드럽게 우회»한다.
            for (let k = 0; k < WALK.TURN.length && !moved; k++) {
              const a = WALK.TURN[k], cs = Math.cos(a), sn = Math.sin(a);
              moved = this.tryWalk(c, nx * cs - ny * sn, nx * sn + ny * cs, stepLen);
            }
          }
          if (moved) wk.blocked = Math.max(0, wk.blocked - d);
          else {
            wk.blocked += d;
            if (wk.blocked >= WALK.STUCK_RESET) {
              wk.target = null; wk.blocked = 0;
              wk.state = 'look'; wk.t = 0.6 + this.rng() * 1.4;
              this.faceRandom(c);
            }
          }
        }
      }
    } else if (wk.state === 'rest') {
      if (wk.t <= 0 && !this.startWalk(c)) { wk.state = 'look'; wk.t = 0.8; }
    } else if (wk.state === 'look') {
      if (wk.t <= 0) { if (!this.startWalk(c)) { wk.state = 'rest'; wk.t = 1.8; } }
      else if (this.rng() < WALK.REST_TURNS * d) this.faceRandom(c);
    } else if (wk.state === 'chat') {
      const partner = wk.partner ? this.byId[wk.partner] : null;
      if (!partner || !partner.alive) { wk.partner = null; wk.state = 'look'; wk.t = 0.7; }
      else {
        this.faceTowards(c, partner);
        if (wk.t <= 0) { wk.partner = null; wk.state = 'look'; wk.t = 0.5 + this.rng() * 1.0; }
      }
    } else {  // idle → 곷 바로 걷기 시작한다(도착 직후 잠깐 서 있는 정도)
      if (wk.t <= 0) { if (!this.startWalk(c)) { wk.state = 'rest'; wk.t = 0.8 + this.rng() * 2.0; } }
    }
    wk.inPlace = wk.state !== 'walk';
    c.moving = wk.state === 'walk';
    c.phase = c.moving ? (c.phase + d * (wk.speed / 5.2)) % 120 : 0;
  };

  // 겹친 국민을 살짝 밀어내 서로 통과하지 않게 한다(작은 격자 사용).
  // 분리 거리는 각자의 스프라이트 반폭(8·10·12px)에서 나온다 — 큰 국민은 더 넓게 벌어진다.
  Sim.prototype.separate = function () {
    const arr = this.aliveList();
    const n = arr.length;
    if (n < 2) return;
    const cell = 24, grid = Object.create(null);
    for (let i = 0; i < n; i++) {
      const c = arr[i];
      const k = (Math.floor(c.x / cell)) + ',' + (Math.floor(c.y / cell));
      (grid[k] || (grid[k] = [])).push(c);
    }
    for (let i = 0; i < n; i++) {
      const c = arr[i];
      const rc = npcRadius(c.age);
      const gx = Math.floor(c.x / cell), gy = Math.floor(c.y / cell);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const list = grid[(gx + ox) + ',' + (gy + oy)];
          if (!list) continue;
          for (let j = 0; j < list.length; j++) {
            const o = list[j];
            if (o === c || o.index < c.index) continue;   // 같은 쪽은 한 번만
            const want = (rc + npcRadius(o.age)) * 0.62;   // 겹치지 않게 설 거리(px)
            const dx = c.x - o.x, dy = c.y - o.y, d2 = dx * dx + dy * dy;
            if (d2 > want * want) continue;
            if (d2 < 0.04) {
              const jx = c.x + (this.rng() - 0.5) * 0.8, jy = c.y + (this.rng() - 0.5) * 0.8;
              if (this.canStand(jx, jy)) { c.x = jx; c.y = jy; }
              continue;
            }
            const dist = Math.sqrt(d2), push = (want - dist) * 0.35;
            const nx = dx / dist * push, ny = dy / dist * push;
            const cx = c.x + nx, cy = c.y + ny;
            if (this.canStand(cx, cy)) { c.x = cx; c.y = cy; }
            const ox2 = o.x - nx, oy2 = o.y - ny;
            if (this.canStand(ox2, oy2)) { o.x = ox2; o.y = oy2; }
          }
        }
      }
    }
  };

  // 프레임마다 호출: 이동 1틱(초 단위 dt)
  Sim.prototype.step = function (dt) {
    if (!this.motion) return 0;
    const d = Math.min(Math.max(0, Number(dt) || 0), 0.12);
    if (d <= 0) return 0;
    const arr = this.aliveList();
    for (let i = 0; i < arr.length; i++) if (arr[i].alive) this.stepCitizen(arr[i], d);
    this.separate();
    this.walkFrame = (this.walkFrame || 0) + 1;
    return arr.length;
  };

  // 지금 행동을 우리말로
  Sim.prototype.activityOf = function (c) {
    if (!c) return '서 있는 중';
    const wk = c.walk;
    if (!wk) return '서 있는 중';
    if (c.age < TEEN_FROM) {
      if (wk.state === 'walk') return '뛰어노는 중';
      if (wk.state === 'chat') return '친구와 노는 중';
    }
    if (wk.state === 'chat') return '이야기 중';
    return ACTIVITY[wk.state] || '서 있는 중';
  };

  // 행동 분포(테스트·패널 표시용)
  Sim.prototype.walkSummary = function () {
    const out = { walk: 0, rest: 0, look: 0, chat: 0, idle: 0, total: 0 };
    const arr = this.aliveList();
    for (let i = 0; i < arr.length; i++) {
      const st = (arr[i].walk && arr[i].walk.state) || 'idle';
      out[st] = (out[st] || 0) + 1;
      out.total++;
    }
    return out;
  };

  /* ── 4-7. 인구수 맞추기(정해진 수의 국민) ───────────────────── */
  Sim.prototype.removeCitizens = function (n) {
    let removed = 0;
    const want = Math.max(0, Math.floor(n || 0));
    // 가족 관계가 적은 사람부터 내보낸다(기록 훼손 최소화)
    for (let i = this.citizens.length - 1; i >= 0 && removed < want; i--) {
      const c = this.citizens[i];
      if (!c.alive || c.spouse || c.children.length) continue;
      c.alive = false; c.deathYear = null; c.deathCause = null; c.departed = true;
      this.citizens.splice(i, 1);
      delete this.byId[c.id];
      removed++;
    }
    // 가족이 있어도 수를 맞추기 위해 마지막 사람까지 (관계 정리)
    for (let i = this.citizens.length - 1; i >= 0 && removed < want; i--) {
      const c = this.citizens[i];
      if (!c.alive) continue;
      const sp = c.spouse ? this.byId[c.spouse] : null;
      if (sp) { sp.spouse = null; sp.spouseStatus = 'single'; sp.lastSpouse = c.id; }
      for (const pid of c.parents) { const p = this.byId[pid]; if (p) p.children = p.children.filter((id) => id !== c.id); }
      c.alive = false; c.deathYear = null; c.deathCause = null; c.departed = true;
      this.citizens.splice(i, 1);
      delete this.byId[c.id];
      removed++;
    }
    this.refreshCounts();
    return removed;
  };

  Sim.prototype.setPopulation = function (n) {
    const target = clamp(Math.floor(Number(n) || 0), 0, this.max);
    if (target > this.aliveCount) this.addImmigrants(target - this.aliveCount);
    else if (target < this.aliveCount) this.removeCitizens(this.aliveCount - target);
    this.refreshCounts();
    return { requested: target, alive: this.aliveCount, cap: this.max };
  };

  Sim.prototype.setMotion = function (on) {
    this.motion = !!on;
    return this.motion;
  };

  Sim.prototype.reset = function () {
    this.year = 0;
    this.serial = 0;
    this.citizens = [];
    this.byId = Object.create(null);
    this.aliveArr = [];
    this.aliveCount = 0;
    this.clanSerial = Object.create(null);
    this.log = [];
    this.stats = {immigrated: 0, born: 0, married: 0, divorced: 0, illnessDeath: 0, oldAgeDeath: 0, transitioned: 0, promoted: 0, retired: 0};
  };

  Sim.prototype.setAutoImmigration = function (on) {
    this.autoImmigration = !!on;
    return this.autoImmigration;
  };

  /* ── 5. 렌더러: 뷰포트 안 국민만 그린다 ─────────────────────── */
  const CitizenRenderer = {
    // 나이대별 스프라이트 크기(페이지·테스트에서도 같은 값을 쓴다)
    sizeForAge: sizeForAge,
    SPRITE_SIZES: SPRITE_SIZES,
    SPRITE_DESIGN: SPRITE_DESIGN,
    draw: function (g, sim, view, now) {
      if (!sim) return 0;
      const z = view.zoom || 1;
      const pad = 40;
      const x0 = view.x - pad, y0 = view.y - pad;
      const x1 = view.x + view.w / z + pad, y1 = view.y + view.h / z + pad;
      const list = sim.queryVisible(x0, y0, x1, y1);
      const selected = CitizenRenderer.selectedId;
      for (let i = 0; i < list.length; i++) CitizenRenderer.drawOne(g, list[i], now, z);
      if (selected) {
        const c = sim.byId[selected];
        if (c && c.alive) CitizenRenderer.drawMarker(g, c, now);
      }
      CitizenRenderer.drawLabel(g, sim, view, now);
      return list.length;
    },
    drawMarker: function (g, c, now) {
      const sz = sizeForAge(c.age);
      g.save();
      g.strokeStyle = '#ffe066';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(c.x, c.y - sz.h / 2, Math.max(sz.w, sz.h) / 2 + 4 + Math.sin((now || 0) / 250) * 1.5, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    },
    /* 한 사람 그리기. 스프라이트 상자는 정확히 sizeForAge(age) 크기이고
     * 발끝이 (c.x, c.y), 가로 중심이 c.x 다. 설계 도트(24×32)를 실제 크기로 줄여 쓴다. */
    drawOne: function (g, c, now, zoom) {
      const sz = sizeForAge(c.age);
      const W = sz.w, H = sz.h;
      const wk = c.walk || {};
      const walking = wk.state === 'walk';
      const step = walking ? Math.sin((c.phase || 0) * 1.55) : 0;      // -1..1
      // 걸을 때 몸 전체를 위아래로 들썩이지 않는다(어깨가 과하게 움직여 보이던 원인).
      // 쉬는 중의 숨쉬기만 1도트 남긴다.
      const bob = (!walking && wk.state === 'rest')
        ? (Math.sin(((now || 0) / 780) + c.index) > 0.5 ? 1 : 0) : 0;
      const x = Math.round(c.x), y = Math.round(c.y) - bob;
      const left = x - (W >> 1), top = y - H;
      const L = c.look, dir = c.dir || 'down';
      const side = dir === 'left' || dir === 'right';
      const back = dir === 'up';
      const flip = dir === 'left';
      // 설계 좌표(0~24, 0~32) → 실제 픽셀 경계
      const RX = W / SPRITE_DESIGN.w, RY = H / SPRITE_DESIGN.h;
      const px = (v) => Math.round(v * RX);
      const py = (v) => Math.round(v * RY);
      const r = (x0, y0, x1, y1, col) => {
        let a = px(x0), b = px(x1);
        if (flip) { const t = W - b; b = W - a; a = t; }
        const w = b - a, h = py(y1) - py(y0);
        if (w <= 0 || h <= 0) return;
        g.fillStyle = col;
        g.fillRect(left + a, top + py(y0), w, h);
      };
      // 걷기 흔들림은 작게(최대 2도트). 어깨(소매)는 고정하고 손만 1도트 흔든다.
      const swing = walking ? Math.round(step * 2) : 0;        // -2..2 보폭·발 들림
      const handOff = walking ? Math.round(step) : 0;          // -1..1 손 흔들림
      const liftL = Math.max(0, -swing), liftR = Math.max(0, swing);   // 들린 발
      const stride = swing;                                    // 옆모습 앞뒤 보폭
      // 1) 발밑 도트 그림자(발을 그리기 전에 깔아 둔다)
      r(2, 30, 22, 32, 'rgba(12,30,20,.28)');
      // 2) 다리(바지) — 3) 신발은 짙은 그늘
      if (side) {
        // 옆모습: 두 다리가 거의 겹친 채 앞뒤로만 벌어진다(옆으로 벌어지던 문제 해결).
        // 먼 쪽 다리를 먼저 살짝 어둡게, 가까운 쪽 다리를 그 위에 그린다.
        const sp = Math.abs(stride);                                   // 보폭(0..2)
        const fX = stride >= 0 ? 9 - sp : 10 + sp;                     // 먼 다리
        const nX = stride >= 0 ? 10 + sp : 9 - sp;                     // 가까운 다리
        const fLift = stride > 0 ? 2 : 0, nLift = stride < 0 ? 2 : 0;   // 뒤로 간 발은 살짝 들린다
        r(8, 24, 16, 26, L.pants);                                      // 골반은 한 덩어리
        r(fX, 24, fX + 5, 30 - fLift, L.pants);
        r(fX, 24, fX + 5, 30 - fLift, 'rgba(0,0,0,.22)');
        r(fX - 1, 30 - fLift, fX + 4, 32 - fLift, 'rgba(0,0,0,.55)');
        r(nX, 24, nX + 5, 30 - nLift, L.pants);
        r(nX - 1, 30 - nLift, nX + 4, 32 - nLift, 'rgba(0,0,0,.55)');
      } else {
        r(6, 24, 10, 30 - liftL, L.pants);
        r(14, 24, 18, 30 - liftR, L.pants);
        r(4, 30 - liftL, 10, 32 - liftL, 'rgba(0,0,0,.55)');
        r(14, 30 - liftR, 20, 32 - liftR, 'rgba(0,0,0,.55)');
      }
      // 4) 몸통(셔츠)과 밑단 그늘 — 옆모습은 조금 좁게
      r(side ? 7 : 6, 16, side ? 17 : 18, 26, L.shirt);
      r(side ? 7 : 6, 24, side ? 17 : 18, 26, 'rgba(0,0,0,.12)');
      // 5) 팔(셔츠)·손(살색) — 어깨는 제자리에 두고 손만 흔든다(옆모습은 한쪽 팔만)
      if (side) {
        r(13, 17, 17, 22, L.shirt);                           // 어깨 소매는 제자리
        r(13, 17, 17, 22, 'rgba(0,0,0,.10)');                 // 소매 그늘
        r(13 - handOff * 2, 22, 16 - handOff * 2, 25, L.skin);
      } else {
        r(2, 18, 6, 22, L.shirt);
        r(18, 18, 22, 22, L.shirt);
        r(2, 18, 6, 22, 'rgba(0,0,0,.08)');
        r(18, 18, 22, 22, 'rgba(0,0,0,.08)');
        r(2, 22 + handOff, 6, 25 + handOff, L.skin);
        r(18, 22 - handOff, 22, 25 - handOff, L.skin);
      }
      // 6) 머리카락 — 유저 캐릭터와 같은 12×16 도트 구성(넓은 머리)
      r(6, 0, 18, 2, L.hair);          // 정수리
      r(2, 2, 22, 4, L.hair);          // 머리 띠
      r(0, 4, 24, 14, L.hair);         // 머리카락 전체 폭
      // 7) 얼굴 — 정면·옆모습·뒤통수
      if (back) {
        r(4, 6, 20, 16, L.hair);       // 뒤통수는 머리카락으로 덮는다
        r(10, 16, 14, 20, L.skin);     // 목덜미
        r(10, 18, 14, 20, 'rgba(0,0,0,.12)');
      } else if (side) {
        r(10, 6, 20, 16, L.skin);      // 옆얼굴
        r(10, 16, 18, 18, 'rgba(0,0,0,.12)');
        r(6, 6, 12, 8, L.hair);        // 앞머리
        if (zoom >= 1.5) r(16, 10, 18, 14, '#2b2b30');   // 한쪽 눈
        r(18, 12, 20, 14, 'rgba(0,0,0,.10)');            // 코 그림자
      } else {
        r(4, 6, 20, 16, L.skin);       // 얼굴
        r(6, 16, 18, 18, 'rgba(0,0,0,.12)');   // 턱 그늘
        r(4, 6, 8, 8, L.hair);         // 앞머리 왼쪽
        r(14, 6, 20, 8, L.hair);       // 앞머리 오른쪽
        if (zoom >= 1.5) {
          r(6, 10, 8, 14, '#2b2b30');
          r(16, 10, 18, 14, '#2b2b30');
        }
        r(4, 12, 6, 14, 'rgba(239,157,142,.55)');   // 볼
        r(18, 12, 20, 14, 'rgba(239,157,142,.55)');
      }
      // 8) 행동 표시: 쉬는 중 · 이야기 중
      if (wk.state === 'rest' && Math.sin(((now || 0) / 620) + c.index) > 0.2) {
        g.fillStyle = 'rgba(255,255,255,.62)';
        g.fillRect(x + (W >> 2), top - 3, 2, 2);
        g.fillRect(x + (W >> 1) + 1, top - 6, 3, 2);
      } else if (wk.state === 'chat') {
        g.fillStyle = 'rgba(214,244,255,.8)';
        g.fillRect(x - (W >> 2), top - 4, (W >> 1) + 2, 3);
        g.fillRect(x + (W >> 1), top - 1, 4, 2);
      }
    },

    // 선택한 국민의 말풍선(화면 크기 고정). label = {id, lines:[...]}
    label: null,
    drawLabel: function (g, sim, view, now) {
      const spec = CitizenRenderer.label;
      if (!spec || !spec.id || !sim) return;
      const c = sim.byId[spec.id];
      if (!c || !c.alive) return;
      const lines = (spec.lines || []).slice(0, 4);
      if (!lines.length) return;
      const z = Math.max(0.35, (view && view.zoom) || 1);
      g.save();
      g.translate(c.x, c.y - sizeForAge(c.age).h - 2);   // 스프라이트 머리 위
      g.scale(1 / z, 1 / z);
      g.font = '600 11px system-ui, sans-serif';
      let w = 0;
      for (let i = 0; i < lines.length; i++) w = Math.max(w, String(lines[i]).length * 6.2);
      w = Math.min(220, w + 14);
      const h = lines.length * 14 + 8;
      g.fillStyle = 'rgba(8,26,20,.92)';
      g.fillRect(-w / 2, -h - 6, w, h);
      g.fillStyle = 'rgba(8,26,20,.92)';
      g.fillRect(-4, -7, 8, 5);
      g.fillStyle = '#eafff3';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let i = 0; i < lines.length; i++) {
        g.fillText(String(lines[i]), 0, -h - 6 + 11 + i * 14, w - 8);
      }
      g.restore();
    },
    selectedId: null
  };

  /* ── 7. 내보내기 ─────────────────────────────────────────────── */
  const API = {
    MAX_POPULATION: MAX_POPULATION,
    IQ_MIN: IQ_MIN, IQ_MAX: IQ_MAX, ADULT_AGE: ADULT_AGE,
    TEEN_FROM: TEEN_FROM, TEEN_TO: TEEN_TO, RETIRE_AGE: RETIRE_AGE, AGE_CAP: AGE_CAP,
    create: function (opts) { return new Sim(opts); },
    makeRng: makeRng,
    rint: rint, pick: pick, chance: chance, pickWeighted: pickWeighted, shuffle: shuffle,
    idHex: idHex,
    inheritIQ: inheritIQ,
    inheritHealth: inheritHealth,
    rollSex: rollSex,
    isKin: isKin,
    compatible: compatible,
    pairEligible: pairEligible,
    acceptedBy: acceptedBy,
    fmtMoney: fmtMoney,
    SEX_WEIGHT: SEX_WEIGHT,
    WALK: WALK,
    ACTIVITY: ACTIVITY,
    WALK_STATES: WALK_STATES,
    SPRITE_SIZES: SPRITE_SIZES,
    SPRITE_DESIGN: SPRITE_DESIGN,
    sizeForAge: sizeForAge,
    npcRadius: npcRadius,
    stageOf: stageOf,
    newWalker: newWalker,
    SEX_LABEL: SEX_LABEL, GENDER_LABEL: GENDER_LABEL, ORIENT_LABEL: ORIENT_LABEL, STATUS_LABEL: STATUS_LABEL,
    JOBS: JOBS, JOB_CODES: JOB_CODES, DISTRICTS: DISTRICTS, SURNAME_WEIGHT: SURNAME_WEIGHT,
    Sim: Sim
  };

  global.CitizenSim = API;
  global.CitizenRenderer = CitizenRenderer;

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : this);
