/*!
 * citizens.js — 신대한국 국가 게임 프젝 규칙 기반 국민 시뮬레이션
 * ------------------------------------------------------------------
 * · 이주민 생성(수동/자동) + 연도별 생애주기(나이·거주·성장·취업·은퇴)
 * · 결혼·이혼·출생·병사·노화 사망, IQ/건강 유전 공식, 계급 제도
 * · 생존 인구 상한 MAX_POPULATION = 500
 *
 * 구성
 *   window.CitizenSim      … 순수 시뮬레이션 로직(DOM 없이 동작, 테스트 대상)
 *   window.CitizenRenderer … 맵 위 국민 렌더링(뷰포트 안만 그림)
 *   window.CitizenUI       … 국민 패널(목록·검색·상세·통계)
 *
 * island_base.html이 <script src="citizens.js"></script> 로 먼저 불러온다.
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
    if (b.facility.length && r < 0.6) return pick(this.rng, b.facility);
    if (b.road.length && r < 0.92) return pick(this.rng, b.road);
    if (b.land.length) return pick(this.rng, b.land);
    return pick(this.rng, this.spawnPoints);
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
      if (x > T && y > T && x < this.width * T - T && y < this.height * T - T && this.passable(x, y)) return [x, y];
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
      x: 0, y: 0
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
    if (tier < ceiling) tier = ceiling;
    tier = clamp(tier, ceiling, 5);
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

  Sim.prototype.queryVisible = function (x0, y0, x1, y1) {
    const out = [];
    const arr = this.aliveList();
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      if (c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1) out.push(c);
    }
    return out;
  };

  Sim.prototype.findAt = function (wx, wy, radius) {
    const r = radius == null ? 16 : radius;
    let best = null, bestD = r * r;
    const arr = this.aliveList();
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      const dx = c.x - wx, dy = c.y - wy - 8;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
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
      return list.length;
    },
    drawMarker: function (g, c, now) {
      g.save();
      g.strokeStyle = '#ffe066';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(c.x, c.y - 6, 13 + Math.sin((now || 0) / 250) * 1.5, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    },
    drawOne: function (g, c, now, zoom) {
      const scale = c.age < TEEN_FROM ? 0.62 : c.age < ADULT_AGE ? 0.8 : 1;
      const bob = Math.sin(((now || 0) / 620) + (c.index % 17)) > 0.6 ? 0 : 1;
      const x = Math.round(c.x), y = Math.round(c.y) - bob;
      const L = c.look;
      g.fillStyle = 'rgba(12,30,20,.28)';
      g.fillRect(x - 4, y - 1, 8, 3);
      // 다리
      g.fillStyle = L.pants;
      g.fillRect(x - 3, y - 6 * scale, 2, 5 * scale);
      g.fillRect(x + 1, y - 6 * scale, 2, 5 * scale);
      // 몸통
      g.fillStyle = L.shirt;
      g.fillRect(x - 4, y - 12 * scale, 8, 7 * scale);
      // 머리
      g.fillStyle = L.skin;
      g.fillRect(x - 3, y - 18 * scale, 7, 6 * scale);
      // 머리카락
      g.fillStyle = L.hair;
      g.fillRect(x - 3, y - 19 * scale, 7, 2.6 * scale);
      g.fillRect(x - 4, y - 18 * scale, 1.6, 3.4 * scale);
      // 눈(가까이 볼 때만)
      if (zoom >= 1.5) {
        g.fillStyle = '#2b2b30';
        g.fillRect(x - 2, y - 16 * scale, 1, 1.4);
        g.fillRect(x + 1.4, y - 16 * scale, 1, 1.4);
      }
    },
    selectedId: null
  };

  /* ── 6. UI 패널 ─────────────────────────────────────────────── */
  const SPEEDS = [{label: '1×', ms: 1100}, {label: '2×', ms: 550}, {label: '4×', ms: 260}];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[m];
    });
  }

  const CitizenUI = {
    sim: null, toast: null, panel: null, speed: 1, timer: null, open: false, selected: null,

    attach: function (opts) {
      opts = opts || {};
      this.sim = opts.sim || null;
      this.toast = opts.toast || function () {};
      this.timer && clearInterval(this.timer);
      this.timer = null;
      this.selected = null;
      CitizenRenderer.selectedId = null;
      const d = (typeof document !== 'undefined') ? document : null;
      this.panel = d ? d.getElementById('civPanel') : null;
      this.open = !(d && d.body && d.body.classList && d.body.classList.contains('mobile'));
      if (this.panel) this.panel.classList.toggle('collapsed', !this.open);
      const headBtn = d ? d.getElementById('civBtn') : null;
      if (headBtn) headBtn.setAttribute('aria-pressed', String(this.open));
      const toggleBtn = d ? d.getElementById('civToggle') : null;
      if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(this.open));
      this.bind();
      this.refresh();
      return this;
    },

    el: function (id) {
      return (typeof document !== 'undefined') ? document.getElementById(id) : null;
    },

    bind: function () {
      const ui = this;
      const byId = (id) => ui.el(id);
      const addBtn = byId('civAdd');
      if (addBtn) addBtn.onclick = function (ev) {
        const t = ev.target.closest ? ev.target.closest('[data-add]') : ev.target;
        const n = Number((t && t.getAttribute && t.getAttribute('data-add')) || 0);
        if (n > 0) ui.addImmigrants(n);
      };
      const autoBtn = byId('civAuto');
      if (autoBtn) autoBtn.onclick = function () {
        if (!ui.sim) return;
        const on = ui.sim.setAutoImmigration(!ui.sim.autoImmigration);
        autoBtn.setAttribute('aria-pressed', String(on));
        autoBtn.textContent = on ? '자동 이주 ●' : '자동 이주';
        ui.toast(on ? '매년 이주민이 조금씩 들어옵니다.' : '자동 이주를 껐습니다.');
        ui.refresh();
      };
      const nextBtn = byId('civNext');
      if (nextBtn) nextBtn.onclick = function () { ui.step(); };
      const playBtn = byId('civPlay');
      if (playBtn) playBtn.onclick = function () { ui.togglePlay(); };
      const speedBtn = byId('civSpeed');
      if (speedBtn) speedBtn.onclick = function () {
        ui.speed = (ui.speed + 1) % SPEEDS.length;
        speedBtn.textContent = SPEEDS[ui.speed].label;
        if (ui.timer) { ui.togglePlay(); ui.togglePlay(); }
      };
      const resetBtn = byId('civReset');
      if (resetBtn) resetBtn.onclick = function () {
        if (!ui.sim) return;
        ui.sim.reset();
        ui.selected = null;
        CitizenRenderer.selectedId = null;
        ui.refresh();
        ui.toast('국민 기록을 초기화했습니다.');
      };
      const toggle = byId('civToggle');
      if (toggle) toggle.onclick = function () { ui.setOpen(!ui.open); };
      const closeDetail = () => { ui.selected = null; CitizenRenderer.selectedId = null; ui.refresh(); };
      const detail = byId('civDetail');
      if (detail) detail.onclick = function (ev) {
        const t = ev.target.closest ? ev.target.closest('[data-close]') : null;
        if (t) closeDetail();
      };
      const list = byId('civList');
      if (list) list.onclick = function (ev) {
        const row = ev.target.closest ? ev.target.closest('[data-id]') : null;
        if (!row) return;
        ui.select(row.getAttribute('data-id'));
      };
      const search = byId('civSearch');
      if (search) search.oninput = function () { ui.renderList(); };
      const filter = byId('civFilter');
      if (filter) filter.onchange = function () { ui.renderList(); };
      const log = byId('civLog');
      if (log) log.onclick = function (ev) {
        const row = ev.target.closest ? ev.target.closest('[data-id]') : null;
        if (row) ui.select(row.getAttribute('data-id'));
      };
    },

    setOpen: function (open) {
      this.open = !!open;
      if (this.panel) this.panel.classList.toggle('collapsed', !this.open);
      const toggle = this.el('civToggle');
      if (toggle) toggle.setAttribute('aria-expanded', String(this.open));
      const btn = this.el('civBtn');
      if (btn) btn.setAttribute('aria-pressed', String(this.open));
      if (this.open) this.refresh();
    },

    addImmigrants: function (n) {
      if (!this.sim) return;
      const res = this.sim.addImmigrants(n);
      if (res.added === 0) this.toast('생존 인구가 상한 ' + res.cap + '명에 도달했습니다.');
      else if (res.blocked > 0) this.toast(res.added + '명 이주 · 상한 ' + res.cap + '명이라 ' + res.blocked + '명은 들어오지 못했습니다.');
      else this.toast(res.added + '명이 이주해 왔습니다. (' + res.alive + ' / ' + res.cap + ')');
      this.refresh();
    },

    step: function () {
      if (!this.sim) return;
      const r = this.sim.advanceYear();
      if (this.toast && this.open === false) this.toast(r.year + '년차 · ' + r.alive + '명');
      this.refresh();
    },

    togglePlay: function () {
      const btn = this.el('civPlay');
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
        if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.textContent = '▶ 자동'; }
        return;
      }
      if (!this.sim) return;
      const ui = this;
      this.timer = setInterval(function () { ui.step(); }, SPEEDS[ui.speed].ms);
      if (btn) { btn.setAttribute('aria-pressed', 'true'); btn.textContent = '⏸ 일시정지'; }
    },

    select: function (id) {
      this.selected = id;
      CitizenRenderer.selectedId = id;
      this.refresh();
      const d = this.el('civDetail');
      if (d && d.scrollIntoView) d.scrollIntoView({block: 'nearest'});
    },

    refresh: function () {
      if (!this.sim) return;
      const s = this.el('civPop');
      if (s) s.textContent = this.sim.aliveCount;
      const cap = this.el('civCap');
      if (cap) cap.textContent = this.sim.aliveCount >= this.sim.max ? '상한 도달 · 추가 이주·출산이 막힙니다' : '';
      const y = this.el('civYear');
      if (y) y.textContent = this.sim.year + '년차';
      this.renderStats();
      this.renderList();
      this.renderDetail();
      this.renderLog();
    },

    renderStats: function () {
      const el = this.el('civStats');
      if (!el || !this.sim) return;
      const st = this.sim.stats;
      const cells = [
        ['출생', st.born], ['이주', st.immigrated], ['결혼', st.married], ['이혼', st.divorced],
        ['병사', st.illnessDeath], ['노화', st.oldAgeDeath], ['은퇴', st.retired], ['전환', st.transitioned]
      ];
      el.innerHTML = cells.map(function (c) {
        return '<span><b>' + c[1] + '</b>' + c[0] + '</span>';
      }).join('');
    },

    renderList: function () {
      const el = this.el('civList');
      if (!el || !this.sim) return;
      const search = this.el('civSearch');
      const filter = this.el('civFilter');
      const res = this.sim.list({
        query: search && search.value ? search.value : '',
        filter: filter && filter.value ? filter.value : 'alive',
        limit: 150
      });
      if (!res.total) {
        el.innerHTML = '<div class="civempty">아직 국민이 없습니다. <b>+10명</b>으로 이주민을 받아 보세요.</div>';
        return;
      }
      const rows = res.rows.map(function (r) {
        return '<button class="civrow' + (r.alive ? '' : ' dead') + '" data-id="' + esc(r.id) + '">' +
          '<b>' + esc(r.name) + '</b>' +
          '<span>' + esc(r.id) + ' · ' + r.age + '세 · ' + esc(r.status) + ' · ' + esc(r.job) + '</span>' +
          '</button>';
      }).join('');
      el.innerHTML = rows + (res.total > res.rows.length
        ? '<div class="civempty">외 ' + (res.total - res.rows.length) + '명 (검색으로 좁혀 보세요)</div>' : '');
    },

    renderDetail: function () {
      const el = this.el('civDetail');
      if (!el) return;
      if (!this.selected || !this.sim) { el.hidden = true; el.innerHTML = ''; return; }
      const d = this.sim.detail(this.selected);
      if (!d) { el.hidden = true; el.innerHTML = ''; return; }
      const rel = (arr, empty) => arr.length
        ? arr.map(function (p) {
          return '<button class="civlink" data-id="' + esc(p.id) + '">' + esc(p.name) + (p.alive ? '' : ' †') + '</button>';
        }).join('')
        : '<span class="civnone">' + empty + '</span>';
      const chron = d.chron.length
        ? d.chron.map(function (e) { return '<li><b>' + e.year + '년</b> ' + esc(e.text) + '</li>'; }).join('')
        : '<li class="civnone">기록 없음</li>';
      el.hidden = false;
      el.innerHTML =
        '<div class="civdhead"><strong>' + esc(d.name) + '</strong><button data-close aria-label="닫기">✕</button></div>' +
        '<div class="civdsub">' + esc(d.id) + ' · ' + esc(d.clan) + ' 가문 · ' + d.age + '세(' + esc(d.stage) + ')' +
        (d.alive ? '' : ' · <b>사망 ' + d.deathYear + '년(' + esc(d.deathCause) + ')</b>') + '</div>' +
        '<dl class="civdgrid">' +
        '<dt>성별</dt><dd>' + esc(d.sex) + (d.disabled ? ' · 무성(장애)' : '') + '</dd>' +
        '<dt>정체성</dt><dd>' + esc(d.gender) + ' / ' + esc(d.orient) + '</dd>' +
        '<dt>IQ</dt><dd>' + d.iq + '</dd>' +
        '<dt>건강</dt><dd>' + d.health + '</dd>' +
        '<dt>신분</dt><dd>' + esc(d.status) + ' · ' + esc(d.subclass) + '</dd>' +
        '<dt>직업</dt><dd>' + esc(d.job) + '</dd>' +
        '<dt>자산</dt><dd>' + esc(d.wealth) + '</dd>' +
        '<dt>거주</dt><dd>' + d.residenceYears + '년 · ' + (d.citizenship ? '시민권' : '시민권 없음') + ' · 세금 ' + d.taxYears + '년</dd>' +
        '<dt>출신지</dt><dd>' + esc(d.origin) + '</dd>' +
        '<dt>정치성향</dt><dd>' + esc(d.politics) + '</dd>' +
        '<dt>부모</dt><dd>' + rel(d.parents, '기록 없음(이주민)') + '</dd>' +
        '<dt>배우자</dt><dd>' + (d.spouse ? '<button class="civlink" data-id="' + esc(d.spouse.id) + '">' + esc(d.spouse.name) + (d.spouse.alive ? '' : ' †') + '</button> <span class="civnone">' + esc(d.spouse.status) + '</span>' : '<span class="civnone">' + (d.spouseStatus || '미혼') + '</span>') + '</dd>' +
        '<dt>자녀</dt><dd>' + rel(d.children, '없음') + '</dd>' +
        '</dl>' +
        '<div class="civdlogtitle">연대기</div><ul class="civdlog">' + chron + '</ul>';
    },

    renderLog: function () {
      const el = this.el('civLog');
      if (!el || !this.sim) return;
      const items = this.sim.log.slice(-6).reverse().map(function (e) {
        const id = e.id ? ' data-id="' + esc(e.id) + '"' : '';
        return '<button class="civlogrow" data-year="' + e.year + '"' + id + '><b>' + e.year + '년</b> ' + esc(e.text) + '</button>';
      });
      el.innerHTML = items.length ? items.join('') : '<div class="civempty">연대기가 여기에 쌓입니다.</div>';
    }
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
    SEX_LABEL: SEX_LABEL, GENDER_LABEL: GENDER_LABEL, ORIENT_LABEL: ORIENT_LABEL, STATUS_LABEL: STATUS_LABEL,
    JOBS: JOBS, JOB_CODES: JOB_CODES, DISTRICTS: DISTRICTS, SURNAME_WEIGHT: SURNAME_WEIGHT,
    Sim: Sim
  };

  global.CitizenSim = API;
  global.CitizenRenderer = CitizenRenderer;
  global.CitizenUI = CitizenUI;

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : this);
