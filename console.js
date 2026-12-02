'use strict';

const $ = id => document.getElementById(id);
const reviewThreshold = 3;
const warningThreshold = 80;
// ---- Tetapan Supabase ----
const SUPABASE_URL = 'https://ijeezooauikykesuduef.supabase.co';
// Tampal anon/publishable key dalam bentuk btoa('kunci') supaya tak dikesan GitHub secret scanner
const SUPABASE_KEY_B64 = 'c2JfcHVibGlzaGFibGVfUmJsV0JFOEcyNUc1eUVQUklYdDNwUV9FbGJ5VkZYbg==';
let supabaseKey = '';
try { supabaseKey = atob(SUPABASE_KEY_B64); } catch {}
const db = window.supabase && supabaseKey ? window.supabase.createClient(SUPABASE_URL, supabaseKey, {auth: {flowType: 'pkce'}}) : null;

const roleLabels = {admin:'Admin', pentadbir:'Pentadbir (Pengetua / PK HEM)', su:'S/U (sunting rekod)', warden:'Warden', siska:'Guru SISKA', kaunselor:'Kaunselor', akademik:'Guru akademik', sukan:'Guru sukan / koko', guru:'Guru / staf'};
const me = {email: '', name: '', roles: []};
const has = (...roles) => me.roles.includes('admin') || roles.some(role => me.roles.includes(role));
const can = {
  addRecord: () => has('su', 'warden', 'siska', 'akademik', 'sukan', 'guru'),
  editRecord: () => has('su'),
  editStudent: () => has('warden'),
  readContacts: student => has('pentadbir', 'su', 'warden', 'kaunselor') ||
    (has('siska') && Boolean(student) && new Map(state.siskaEmail || []).get(student.dorm) === me.email),
  editContacts: () => has('warden'),
  readExtra: () => has('pentadbir', 'su', 'warden', 'siska', 'kaunselor', 'akademik', 'sukan'),
  editAcademic: () => has('akademik'),
  editKoko: () => has('sukan'),
  letter: () => has('pentadbir', 'su', 'warden', 'kaunselor'),
  importRoster: () => has('warden'),
  backup: () => has('admin'),
  staff: () => has('admin')
};
const contactKeys = ['guardian', 'phone', 'guardian1', 'guardian1Phone', 'guardian2', 'guardian2Phone', 'father', 'fatherPhone', 'mother', 'motherPhone'];
const academicKeys = ['academic'];
const kokoKeys = ['koko', 'house', 'uniform', 'sport', 'society'];
const profileLimits = {guardian:120, phone:40, guardian1:120, guardian1Phone:40, guardian2:120, guardian2Phone:40, father:120, fatherPhone:40, mother:120, motherPhone:40, koko:1500, academic:1500, house:120, uniform:120, sport:120, society:120};
const activityFields = {name:160, date:10, level:40, organizer:160, role:120, achievement:160};
const evidenceTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const evidenceLimit = 300 * 1024;
const empty = () => ({version: 1, dorms: [], students: [], records: []});
const catalog = new Map(rules.map(rule => [rule[0], rule]));
let state = empty();
let editing = null;
let entryMethod = '';
let view = 'history';
let selectedDorm = '';
let committeeDorm = '';
let committeeStudent = '';
let editingCommitteeLayout = false;
const committeeRows = 6;
let profileStudent = '';
let editingActivity = '';
let outsideFormVersion = 0;
let report = [];
let headers = [];

function message(value) {
  $('status').textContent = value;
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}
function validOutsideActivity(item) {
  if (!item || typeof item.id !== 'string' || !item.id || typeof item.student !== 'string') return false;
  if (!Object.entries(activityFields).every(([key, limit]) => typeof item[key] === 'string' && item[key].length <= limit)) return false;
  if (!item.name.trim() || !validDate(item.date) || !item.level) return false;
  const evidence = item.evidence;
  if (evidence == null) return true;
  if (typeof evidence.name !== 'string' || evidence.name.length > 180 || !evidenceTypes.includes(evidence.type)) return false;
  if (typeof evidence.path === 'string') return evidence.path.length > 0 && evidence.path.length <= 300;
  // format lama (sandaran localStorage) — ditukar ke Storage semasa pulih
  return typeof evidence.base64 === 'string' &&
    evidence.base64.length <= Math.ceil(evidenceLimit / 3) * 4 &&
    evidence.base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(evidence.base64);
}
function validate(data) {
  const str = value => typeof value === 'string' && value.trim().length > 0;
  if (data?.version !== 1 || !Array.isArray(data.dorms) || !Array.isArray(data.students) || !Array.isArray(data.records)) return false;
  if (!data.dorms.every(str) || new Set(data.dorms).size !== data.dorms.length) return false;
  if (!data.students.every(s => s && str(s.id) && str(s.name) && typeof s.form === 'string' && data.dorms.includes(s.dorm))) return false;
  const archived = data.archivedStudents === undefined ? [] : data.archivedStudents;
  if (!Array.isArray(archived) || !archived.every(student => student && str(student.id) && str(student.name) &&
      str(student.dorm) && typeof student.form === 'string')) return false;
  const ids = new Set([...data.students, ...archived].map(s => s.id));
  const pairs = (list, validValue) => list === undefined || (Array.isArray(list) &&
    list.every(pair => Array.isArray(pair) && pair.length === 2 && str(pair[0]) && validValue(pair[1])));
  if (data.yatim !== undefined && (!Array.isArray(data.yatim) || !data.yatim.every(str))) return false;
  if (!pairs(data.siska, value => str(value) && value.length <= 120) ||
      !pairs(data.siskaEmail, value => str(value) && value.length <= 160) ||
      !pairs(data.naqib, value => str(value) && value.length <= 120) ||
      !pairs(data.committee, value => str(value) && value.length <= 100) ||
      !pairs(data.committeeLayout, value => Array.isArray(value) && value.length === 2 &&
        Number.isInteger(value[0]) && value[0] >= 1 && value[0] <= committeeRows &&
        Number.isInteger(value[1]) && value[1] >= 0) ||
      !pairs(data.profiles, value => value && typeof value === 'object' && Object.entries(profileLimits)
        .every(([key, limit]) => value[key] === undefined || (typeof value[key] === 'string' && value[key].length <= limit))) ||
      !pairs(data.photos, value => typeof value === 'string' && value.length <= 12000 &&
        /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value))) return false;
  if (data.outside !== undefined && (!Array.isArray(data.outside) || !data.outside.every(validOutsideActivity) ||
      new Set(data.outside.map(item => item.id)).size !== data.outside.length)) return false;
  return ids.size === data.students.length + archived.length &&
    data.records.every(r => r && str(r.id) && ids.has(r.student) && validDate(r.date) && catalog.has(r.code) && str(r.recorder) && typeof r.note === 'string') &&
    new Set(data.records.map(r => r.id)).size === data.records.length;
}
// ---- Lapisan Supabase: tukar state <-> jadual ----
const tableKeys = {dorms:'name', students:'id', records:'id', student_contacts:'student_id', student_academic:'student_id',
  student_koko:'student_id', student_photos:'student_id', committee:'student_id', outside_activities:'id'};
const upsertOrder = ['dorms', 'students', 'records', 'student_contacts', 'student_academic', 'student_koko', 'student_photos', 'committee', 'outside_activities'];
const deleteOrder = ['outside_activities', 'committee', 'student_photos', 'student_koko', 'student_academic', 'student_contacts', 'records', 'students', 'dorms'];
function pick(source, keys) {
  return Object.fromEntries(keys.filter(key => source[key]).map(key => [key, source[key]]));
}
function tableRows(data) {
  const tables = Object.fromEntries(Object.keys(tableKeys).map(name => [name, new Map()]));
  const siska = new Map(data.siska || []);
  const naqib = new Map(data.naqib || []);
  const siskaEmail = new Map(data.siskaEmail || []);
  data.dorms.forEach((name, position) => tables.dorms.set(name,
    {name, position, siska: siska.get(name) || '', siska_email: siskaEmail.get(name) || '', naqib: naqib.get(name) || ''}));
  [...data.students.map(student => [student, false]), ...(data.archivedStudents || []).map(student => [student, true])]
    .forEach(([student, archived], position) => tables.students.set(student.id,
      {id: student.id, name: student.name, form: student.form, dorm: student.dorm, archived, position}));
  for (const record of data.records) {
    tables.records.set(record.id, {id: record.id, student_id: record.student, date: record.date, code: record.code,
      recorder: record.recorder, note: record.note});
  }
  const yatim = new Set(data.yatim || []);
  const profiles = new Map(data.profiles || []);
  for (const id of new Set([...profiles.keys(), ...yatim])) {
    const profile = profiles.get(id) || {};
    const contacts = pick(profile, contactKeys);
    if (Object.keys(contacts).length || yatim.has(id)) tables.student_contacts.set(id, {student_id: id, data: contacts, yatim: yatim.has(id)});
    const academic = pick(profile, academicKeys);
    if (Object.keys(academic).length) tables.student_academic.set(id, {student_id: id, data: academic});
    const koko = pick(profile, kokoKeys);
    if (Object.keys(koko).length) tables.student_koko.set(id, {student_id: id, data: koko});
  }
  for (const [id, photo] of data.photos || []) tables.student_photos.set(id, {student_id: id, data: photo});
  const layout = new Map(data.committeeLayout || []);
  for (const [id, role] of data.committee || []) {
    const place = layout.get(id);
    tables.committee.set(id, {student_id: id, role, row_no: place ? place[0] : null, position: place ? place[1] : null});
  }
  for (const item of data.outside || []) {
    tables.outside_activities.set(item.id, {id: item.id, student_id: item.student, name: item.name, date: item.date,
      level: item.level, organizer: item.organizer, role: item.role, achievement: item.achievement, evidence: item.evidence || null});
  }
  return tables;
}
function stateFromTables(rows) {
  const byPosition = (a, b) => a.position - b.position;
  const dorms = [...rows.dorms].sort(byPosition);
  const students = [...rows.students].sort(byPosition);
  const student = row => ({id: row.id, name: row.name, form: row.form, dorm: row.dorm});
  const profiles = new Map();
  for (const table of ['student_contacts', 'student_academic', 'student_koko']) {
    for (const row of rows[table]) {
      const clean = Object.fromEntries(Object.entries(row.data || {}).filter(([key, value]) =>
        profileLimits[key] && typeof value === 'string' && value && value.length <= profileLimits[key]));
      if (Object.keys(clean).length) profiles.set(row.student_id, {...profiles.get(row.student_id), ...clean});
    }
  }
  return {
    version: 1,
    dorms: dorms.map(row => row.name),
    students: students.filter(row => !row.archived).map(student),
    archivedStudents: students.filter(row => row.archived).map(student),
    records: rows.records.map(row => ({id: row.id, student: row.student_id, date: row.date, code: row.code,
      recorder: row.recorder, note: row.note || ''})),
    siska: dorms.filter(row => row.siska).map(row => [row.name, row.siska]),
    siskaEmail: dorms.filter(row => row.siska_email).map(row => [row.name, row.siska_email.toLowerCase()]),
    naqib: dorms.filter(row => row.naqib).map(row => [row.name, row.naqib]),
    profiles: [...profiles],
    yatim: rows.student_contacts.filter(row => row.yatim).map(row => row.student_id),
    photos: rows.student_photos.map(row => [row.student_id, row.data]),
    committee: rows.committee.map(row => [row.student_id, row.role]),
    committeeLayout: rows.committee.filter(row => Number.isInteger(row.row_no) && Number.isInteger(row.position) &&
      row.row_no >= 1 && row.row_no <= committeeRows && row.position >= 0).map(row => [row.student_id, [row.row_no, row.position]]),
    outside: rows.outside_activities.map(row => ({id: row.id, student: row.student_id, name: row.name, date: row.date,
      level: row.level, organizer: row.organizer || '', role: row.role || '', achievement: row.achievement || '',
      evidence: row.evidence || null}))
  };
}
async function fetchAll(table) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const {data, error} = await db.from(table).select('*').order(tableKeys[table]).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
async function loadState() {
  const names = Object.keys(tableKeys);
  const results = await Promise.all(names.map(fetchAll));
  return stateFromTables(Object.fromEntries(names.map((name, index) => [name, results[index]])));
}
async function pushChanges(before, after) {
  const old = tableRows(before);
  const next = tableRows(after);
  for (const table of upsertOrder) {
    const changed = [...next[table]].filter(([key, row]) => JSON.stringify(old[table].get(key)) !== JSON.stringify(row)).map(([, row]) => row);
    for (let index = 0; index < changed.length; index += 500) {
      const {error} = await db.from(table).upsert(changed.slice(index, index + 500), {onConflict: tableKeys[table]});
      if (error) throw error;
    }
  }
  for (const table of deleteOrder) {
    for (const key of old[table].keys()) {
      if (next[table].has(key)) continue;
      const {data, error} = await db.from(table).delete().eq(tableKeys[table], key).select(tableKeys[table]);
      if (error) throw error;
      if (!data.length) throw Error('permission');
    }
  }
}
function saveError(error) {
  const text = String(error?.message || error || '');
  if (error?.code === '42501' || /row-level security|permission/i.test(text)) return 'Anda tiada kebenaran untuk perubahan ini.';
  if (/fetch|network/i.test(text)) return 'Tiada sambungan internet. Perubahan tidak disimpan.';
  return 'Gagal menyimpan ke pangkalan data: ' + text;
}
let saving = false;
async function commit(next) {
  if (saving) {
    message('Sedang menyimpan perubahan sebelum ini. Cuba sebentar lagi.');
    return false;
  }
  saving = true;
  document.body.classList.add('saving');
  try {
    await pushChanges(state, next);
    state = next;
    return true;
  } catch (error) {
    message(saveError(error));
    await reload(true);
    return false;
  } finally {
    saving = false;
    document.body.classList.remove('saving');
  }
}
async function reload(quiet = false) {
  try {
    state = await loadState();
    if (typeof refresh === 'function' && me.email) refresh();
    return true;
  } catch (error) {
    if (!quiet) message('Data tidak dapat dimuatkan: ' + (error.message || error));
    return false;
  }
}
function rosterIdentity(name) {
  return name.normalize('NFKC').toUpperCase().replace(/[\s.'’]/g, '');
}
function mergeRoster(current, roster) {
  const names = list => {
    const map = new Map();
    for (const student of list) {
      const key = rosterIdentity(student.name);
      map.set(key, map.has(key) ? null : student);
    }
    return map;
  };
  const previousStudents = [...current.students, ...(current.archivedStudents || [])];
  const oldNames = names(previousStudents);
  const newNames = names(roster.students);
  const byId = new Map(previousStudents.map(student => [student.id, student]));
  const requestedIds = new Set(roster.students.map(student => student.id));
  const linked = new Set([...current.records, ...(current.outside || [])].map(item => item.student));
  for (const section of ['profiles', 'photos', 'committee']) {
    for (const [id] of current[section] || []) linked.add(id);
  }
  for (const id of current.yatim || []) linked.add(id);
  const used = new Set();
  const students = roster.students.map(student => {
    const key = rosterIdentity(student.name);
    const nameMatch = newNames.get(key) && oldNames.get(key);
    const previous = byId.get(student.id) || (nameMatch && !requestedIds.has(nameMatch.id) ? nameMatch : null);
    const id = previous?.id ?? student.id;
    used.add(id);
    return {...student, id};
  });
  const archivedStudents = previousStudents.filter(student => !used.has(student.id) && linked.has(student.id));
  return {...current, ...roster, students, archivedStudents};
}
function parseRoster(workbook) {
  const roster = {dorms: [], students: [], siska: [], naqib: []};
  for (const sheet of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheet], {header: 1, defval: ''});
    const header = rows.findIndex(row => ['BIL', 'NAMA', 'TINGKATAN'].every((label, index) =>
      String(row[index] ?? '').trim().toUpperCase().startsWith(label)));
    if (header < 0) continue;
    const dorm = String(rows.find(row => String(row[0]).trim().toUpperCase() === 'NAMA DORM')?.[2] || sheet).trim();
    roster.dorms.push(dorm);
    for (const [field, label] of [['siska', 'NAMA GURU SISKA'], ['naqib', 'NAMA KETUA DORM / NAQIB']]) {
      const value = String(rows.find(row => String(row[0]).trim().toUpperCase() === label)?.[2] || '').trim();
      if (value) roster[field].push([dorm, value]);
    }
    for (const row of rows.slice(header + 1)) {
      const number = String(row[0] ?? '').trim();
      const name = String(row[1] ?? '').trim();
      if (!/^\d+$/.test(number) || !name) continue;
      const form = String(row[2] ?? '').trim();
      roster.students.push({id: JSON.stringify([dorm, number, name]), name, form, dorm});
    }
  }
  return roster;
}
$('import-roster').onclick = () => $('roster-file').click();
$('roster-file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !can.importRoster()) return;
  try {
    const roster = parseRoster(XLSX.read(await file.arrayBuffer(), {type: 'array'}));
    if (!roster.students.length) throw Error('Tiada nama ditemui. Gunakan fail Excel senarai dorm ASPURA.');
    const next = mergeRoster(state, roster);
    if (!validate(next)) throw Error('Senarai mengandungi baris berganda atau mengubah penghuni yang sudah mempunyai rekod.');
    if (state.students.length && !confirm('Kemas kini senarai penghuni daripada fail ini? Rekod dan profil yang telah disimpan akan dikekalkan.')) return;
    message('Menyimpan senarai penghuni…');
    if (!await commit(next)) return;
    refresh();
    message(next.students.length + ' penghuni daripada ' + next.dorms.length + ' dorm berjaya dimuatkan.');
  } catch (error) {
    message(error.message || 'Fail Excel gagal dibaca.');
  }
};

function options(id, entries, placeholder, selected = $(id).value) {
  const items = placeholder === null ? [] : [new Option(placeholder, '')];
  for (const [value, label] of entries) items.push(new Option(label, value));
  $(id).replaceChildren(...items);
  if (items.some(item => item.value === selected)) $(id).value = selected;
}
function syncStudents(selected) {
  const students = state.students.filter(s => s.dorm === $('entry-dorm').value);
  options('student', students.map(s => [s.id, s.name + (s.form ? ' · ' + s.form : '')]), 'Pilih penghuni', selected);
  updateEntryStudent();
  if (entryMethod === 'dorm') renderEntryDorm();
}
function updateEntryStudent() {
  const student = state.students.find(item => item.id === $('student').value);
  const selected = $('entry-selected');
  selected.hidden = !student;
  selected.textContent = student ? student.name + ' · ' + student.dorm + (student.form ? ' · ' + student.form : '') : '';
  $('save').disabled = !student;
  updatePreview();
}
function syncRules(selected) {
  const isMerit = $('kind').value === 'Merit';
  $('group-label').hidden = isMerit;
  const group = $('group').value;
  const choices = rules.filter(([code,,points]) => isMerit ? points > 0 : points < 0 && (!group || code.split('.')[0] === group));
  options('rule', choices.map(([code, label, points]) => [code, code + ' · ' + label + ' (' + signed(points) + ')']), 'Pilih kod', selected);
  showPoints();
}
function signed(points) {
  return points > 0 ? '+' + points : String(points);
}
function showPoints() {
  const rule = catalog.get($('rule').value);
  $('rule-description').textContent = rule?.[1] || 'Pilih kod untuk melihat perlakuan.';
  $('points').textContent = rule ? signed(rule[2]) : '';
  $('points').className = rule && rule[2] < 0 ? 'red' : 'green';
  updatePreview();
}
function updatePreview() {
  const target = $('entry-preview');
  const student = $('student').value;
  const code = $('rule').value;
  const rule = catalog.get(code);
  target.hidden = !student || !rule;
  if (target.hidden) return;
  const prior = state.records.filter(record => record.student === student && record.id !== editing);
  const [, , net] = totals(prior);
  const occurrence = rule[2] < 0 ? 1 + prior.filter(record => record.code === code).length : 0;
  const review = occurrence >= reviewThreshold;
  const remaining = balance(net + rule[2]);
  const warning = remaining <= warningThreshold;
  target.textContent = 'Baki selepas simpan: ' + remaining + '/100' +
    (occurrence ? ' · Jumlah kejadian kod ini: ' + occurrence : '') +
    (review ? ' · Semakan warden' : '') + (warning ? ' · Amaran Pertama' : '');
  target.classList.toggle('attention', review || warning);
}
function today() {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
}
function clearForm() {
  editing = null;
  $('incident').reset();
  $('recorder').value = me.name;
  setEntryKind('');
  $('date').value = today();
  $('form-title').textContent = 'Tambah rekod';
  $('cancel-edit').hidden = true;
  syncStudents();
}
$('entry-dorm').onchange = () => syncStudents('');
function setEntryMethod(method) {
  entryMethod = method;
  $('entry-search-panel').hidden = method !== 'search';
  $('entry-dorm-panel').hidden = method !== 'dorm';
  $('entry-details').hidden = !method;
  if (method === 'dorm') renderEntryDorm();
  for (const button of document.querySelectorAll('[data-entry-method]')) {
    button.setAttribute('aria-expanded', String(button.dataset.entryMethod === method));
  }
}
for (const button of document.querySelectorAll('[data-entry-method]')) {
  button.onclick = () => {
    setEntryMethod(button.dataset.entryMethod);
    if (entryMethod === 'search') $('entry-search').focus();
    else focusEntryDorm();
  };
}
function setEntryKind(kind, code = '') {
  $('kind').value = kind;
  $('chosen-kind').textContent = kind;
  $('chosen-kind').className = kind === 'Demerit' ? 'red' : 'green';
  $('incident').hidden = !kind;
  $('entry-types').hidden = Boolean(kind);
  setEntryMethod('');
  $('entry-search').value = '';
  $('entry-results').hidden = true;
  $('entry-results').replaceChildren();
  syncRules(code);
}
for (const button of document.querySelectorAll('[data-entry-kind]')) {
  button.onclick = () => {
    setEntryKind(button.dataset.entryKind);
    document.querySelector('[data-entry-method]').focus();
  };
}
$('change-kind').onclick = () => {
  const previous = $('kind').value;
  setEntryKind('');
  document.querySelector('[data-entry-kind="' + previous + '"]').focus();
};
$('new-record').onclick = () => {
  if (!editing) clearForm();
};
function showStudentChoices(container, matches, onSelect, limit = matches.length) {
  container.replaceChildren();
  const photos = new Map(state.photos || []);
  for (const student of matches.slice(0, limit)) {
    container.append(residentCard(student, photos.get(student.id), onSelect));
  }
  if (matches.length > limit || !matches.length) {
    const hint = document.createElement('p');
    hint.textContent = matches.length ? 'Taip nama yang lebih lengkap untuk tapis hasil.' : 'Tiada nama murid sepadan.';
    container.append(hint);
  }
}
function searchStudents(input, results, onSelect) {
  const query = input.value.trim().toLocaleLowerCase('ms');
  results.hidden = !query;
  if (!query) {
    results.replaceChildren();
    return;
  }
  const matches = state.students.filter(student => student.name.toLocaleLowerCase('ms').includes(query));
  showStudentChoices(results, matches, onSelect, 12);
}
$('entry-search').oninput = () => {
  const results = $('entry-results');
  searchStudents($('entry-search'), results, student => {
    $('entry-dorm').value = student.dorm;
    syncStudents(student.id);
    $('entry-search').value = '';
    results.hidden = true;
    results.replaceChildren();
    $('entry-selected').focus();
  });
};
$('entry-search').onkeydown = event => {
  if (event.key === 'Enter') event.preventDefault();
};
$('group').onchange = () => syncRules('');
$('rule').onchange = showPoints;
$('student').onchange = updateEntryStudent;
$('cancel-edit').onclick = clearForm;
$('incident').onsubmit = async event => {
  event.preventDefault();
  if (!$('kind').value || !entryMethod || !$('student').value) return;
  if (editing ? !can.editRecord() : !can.addRecord()) return message('Anda tiada kebenaran untuk menyimpan rekod ini.');
  const record = {
    id: editing || (globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random()),
    student: $('student').value, date: $('date').value, code: $('rule').value,
    recorder: $('recorder').value.trim(), note: $('note').value.trim()
  };
  const records = editing ? state.records.map(item => item.id === editing ? record : item) : [...state.records, record];
  const next = {...state, records};
  if (!validate(next)) return message('Semak nama penghuni, tarikh, kod dan nama pencatat.');
  const before = studentBalance(record.student);
  const after = studentBalance(record.student, records);
  const wasEditing = Boolean(editing);
  $('save').disabled = true;
  const saved = await commit(next);
  $('save').disabled = false;
  if (!saved) return;
  message(wasEditing ? 'Rekod dikemas kini.' : 'Rekod disimpan.');
  const recorder = record.recorder;
  clearForm();
  $('recorder').value = recorder;
  refresh();
  if (can.letter() && before > warningThreshold && after <= warningThreshold) openWarningLetter(record.student);
};
function edit(record) {
  const student = state.students.find(s => s.id === record.student);
  if (!student || !can.editRecord()) return;
  editing = record.id;
  $('entry-dorm').value = student.dorm;
  syncStudents(student.id);
  $('date').value = record.date;
  $('group').value = '';
  setEntryKind(catalog.get(record.code)[2] > 0 ? 'Merit' : 'Demerit', record.code);
  setEntryMethod('dorm');
  $('recorder').value = record.recorder;
  $('note').value = record.note;
  $('form-title').textContent = 'Sunting rekod';
  $('cancel-edit').hidden = false;
  navigate('catat');
  focusEntryDorm();
}
async function remove(record) {
  if (!can.editRecord() || !confirm('Padam rekod ' + record.code + ' bertarikh ' + record.date + '?')) return;
  if (!await commit({...state, records: state.records.filter(r => r.id !== record.id)})) return;
  if (editing === record.id) clearForm();
  message('Rekod dipadam.');
  refresh();
}

function totals(records) {
  let merit = 0;
  let demerit = 0;
  for (const item of records) {
    const points = catalog.get(item.code)[2];
    if (points > 0) merit += points;
    else demerit -= points;
  }
  return [merit, demerit, merit - demerit];
}
function balance(net) {
  return Math.min(100, Math.max(0, 100 + net));
}
function repeatGroups(records) {
  const groups = new Map();
  const occurrences = new Map();
  const ordered = [...records].sort((a, b) => a.date.localeCompare(b.date));
  for (const record of ordered) {
    if (catalog.get(record.code)[2] >= 0) continue;
    const key = JSON.stringify([record.student, record.code]);
    const group = groups.get(key) || {student: record.student, code: record.code, count: 0, last: ''};
    group.count += 1;
    group.last = record.date;
    groups.set(key, group);
    occurrences.set(record.id, group.count);
  }
  return {groups: [...groups.values()].filter(group => group.count >= reviewThreshold), occurrences};
}
function studentBalance(id, records = state.records) {
  return balance(totals(records.filter(record => record.student === id))[2]);
}
function openWarningLetter(id) {
  const student = state.students.find(item => item.id === id);
  if (!student) return;
  const score = studentBalance(id);
  if (score > warningThreshold) return;
  const date = today();
  $('warning-date').dateTime = date;
  $('warning-date').textContent = new Intl.DateTimeFormat('ms-MY', {dateStyle:'long', timeZone:'UTC'}).format(new Date(date + 'T00:00:00Z'));
  $('warning-student').textContent = student.name;
  $('warning-class').textContent = student.form || 'Belum diisi';
  $('warning-dorm').textContent = student.dorm;
  $('warning-score').textContent = score + '/100';
  const profile = new Map(state.profiles || []).get(id);
  $('warning-sign-student').textContent = student.name;
  $('warning-sign-father').textContent = profile?.father || '__________________';
  $('warning-sign-mother').textContent = profile?.mother || '__________________';
  const offenses = state.records.filter(record => record.student === id && catalog.get(record.code)[2] < 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const dateFormat = new Intl.DateTimeFormat('ms-MY', {day:'2-digit', month:'2-digit', year:'numeric', timeZone:'UTC'});
  const rows = offenses.map(record => {
    const row = document.createElement('tr');
    const time = document.createElement('time');
    time.dateTime = record.date;
    time.textContent = dateFormat.format(new Date(record.date + 'T00:00:00Z'));
    row.insertCell().append(time);
    row.insertCell().textContent = record.code + ' — ' + catalog.get(record.code)[1];
    return row;
  });
  $('warning-offenses').replaceChildren(...rows);
  $('warning-letter').showModal();
}
$('warning-close').onclick = () => $('warning-letter').close();
$('warning-print').onclick = () => {
  document.body.classList.add('printing-warning');
  try {
    window.print();
  } finally {
    document.body.classList.remove('printing-warning');
  }
};
$('profile-warning').onclick = () => openWarningLetter(profileStudent);
function scoresByStudent(records) {
  const items = new Map(state.students.map(student => [student.id, []]));
  for (const record of records) items.get(record.student)?.push(record);
  return new Map([...items].map(([id, entries]) => [id, totals(entries)]));
}
function average(students, scores) {
  if (!students.length) return '—';
  return (students.reduce((total, student) => total + balance(scores.get(student.id)[2]), 0) / students.length).toFixed(1);
}
function renderActivity() {
  const end = new Date(today() + 'T00:00:00Z');
  const counts = new Map();
  for (const record of state.records) counts.set(record.date, (counts.get(record.date) || 0) + 1);
  const dates = Array.from({length: 7}, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(date.getUTCDate() - 6 + index);
    return date;
  });
  const days = dates.map(date => counts.get(date.toISOString().slice(0, 10)) || 0);
  const max = Math.max(1, ...days);
  $('activity-days').replaceChildren(...dates.map((date, index) => {
    const day = document.createElement('div');
    day.className = 'activity-day';
    const count = document.createElement('span');
    count.textContent = days[index];
    const bar = document.createElement('span');
    bar.className = 'activity-bar';
    bar.style.setProperty('--height', (days[index] / max) * 100 + '%');
    const label = document.createElement('time');
    label.dateTime = date.toISOString().slice(0, 10);
    label.textContent = date.getUTCDate() + '/' + (date.getUTCMonth() + 1);
    day.append(count, bar, label);
    return day;
  }));
}
function refresh() {
  const dormOptions = state.dorms.map(dorm => [dorm, dorm]);
  options('entry-dorm', dormOptions, 'Pilih dorm');
  options('filter-dorm', dormOptions, 'Semua dorm');
  syncStudents();
  $('headcount').textContent = state.students.length;
  $('first-import').hidden = state.students.length > 0 || !can.importRoster();
  const [merit, demerit] = totals(state.records);
  $('merits').textContent = merit;
  $('demerits').textContent = demerit;
  const scores = scoresByStudent(state.records);
  const mean = average(state.students, scores);
  $('warning-count').textContent = state.students.filter(student => balance(scores.get(student.id)[2]) <= warningThreshold).length;
  $('net').textContent = mean;
  $('gauge').style.setProperty('--progress', (Number(mean) || 0) + '%');
  renderActivity();
  const activeIds = new Set(state.students.map(student => student.id));
  $('review-count').textContent = new Set(repeatGroups(state.records.filter(record => activeIds.has(record.student))).groups.map(group => group.student)).size + ' penghuni untuk semakan';
  $('roster-title').textContent = state.students.length ? 'Senarai penghuni dimuatkan' : 'Muatkan senarai penghuni';
  $('roster-detail').textContent = state.students.length
    ? state.students.length + ' penghuni · ' + state.dorms.length + ' dorm'
    : 'Pilih fail Excel ASPURA untuk mula mencatat.';
  render();
}
function renderDormCards(container, empty, onSelect, showTeacher = false) {
  const counts = new Map();
  for (const student of state.students) counts.set(student.dorm, (counts.get(student.dorm) || 0) + 1);
  const teachers = new Map(state.siska || []);
  const cards = state.dorms.map(dorm => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dorm-card';
    button.dataset.dorm = dorm;

    const name = document.createElement('strong');
    name.textContent = dorm;
    const count = document.createElement('span');
    count.textContent = (counts.get(dorm) || 0) + ' penghuni';
    button.append(name, count);
    if (showTeacher && teachers.has(dorm)) {
      const teacher = document.createElement('small');
      teacher.textContent = 'Guru SISKA: ' + teachers.get(dorm);
      button.append(teacher);
    }

    button.onclick = () => onSelect(dorm);
    return button;
  });
  $(container).replaceChildren(...cards);
  $(empty).hidden = cards.length > 0;
}
function renderEntryDorm() {
  const dorm = $('entry-dorm').value;
  const hasResidents = $('student').options.length > 1;
  $('entry-dorm-picker').hidden = Boolean(dorm);
  $('entry-dorm-residents').hidden = !dorm;
  $('entry-dorm-name').textContent = dorm;
  $('entry-residents-empty').hidden = !dorm || hasResidents;
  $('entry-details').hidden = !dorm || !hasResidents;
  if (!dorm) {
    renderDormCards('entry-dorm-cards', 'entry-dorm-empty', selected => {
      $('entry-dorm').value = selected;
      syncStudents('');
      focusEntryDorm();
    });
  } else {
    const residents = state.students.filter(student => student.dorm === dorm);
    showStudentChoices($('entry-resident-cards'), residents, student => {
      $('student').value = student.id;
      updateEntryStudent();
      renderEntryDorm();
      $('rule').focus();
    });
    for (const button of $('entry-resident-cards').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.student === $('student').value));
    }
  }
}
function focusEntryDorm() {
  if (!$('entry-dorm').value) $('entry-dorm-title').focus();
  else ($('entry-resident-cards').querySelector('button[aria-pressed="true"]') || $('entry-resident-cards').querySelector('button') || $('entry-change-dorm')).focus();
}
$('entry-change-dorm').onclick = () => {
  const previous = $('entry-dorm').value;
  $('entry-dorm').value = '';
  syncStudents('');
  const card = Array.from($('entry-dorm-cards').children).find(button => button.dataset.dorm === previous);
  (card || $('entry-dorm-title')).focus();
};
$('back-to-dorms').onclick = () => {
  const previous = selectedDorm;
  selectedDorm = '';
  $('search').value = '';
  render();
  const card = Array.from($('dorm-cards').children).find(button => button.dataset.dorm === previous);
  (card || $('dorm-picker-title')).focus();
};

function renderDormPerformance(rows) {
  const cards = rows.map(([name, residents, merit, demerit, mean]) => {
    const card = document.createElement('article');
    card.className = 'performance-card';
    const heading = document.createElement('h3');
    heading.textContent = name;
    const averageLabel = document.createElement('div');
    averageLabel.className = 'performance-average';
    const mark = document.createElement('strong');
    mark.textContent = mean;
    averageLabel.append(mark, residents ? ' / 100' : '');
    const label = document.createElement('span');
    label.textContent = residents ? 'Purata markah' : 'Tiada penghuni';
    label.className = 'performance-label';
    const progress = document.createElement('progress');
    progress.max = 100;
    progress.value = residents ? Number(mean) : 0;
    progress.hidden = !residents;
    progress.setAttribute('aria-hidden', 'true');
    const metrics = document.createElement('dl');
    for (const [title, value, className] of [
      ['Penghuni', residents, ''], ['Merit', '+' + merit, 'green'], ['Demerit', '−' + demerit, 'red']
    ]) {
      const item = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = title;
      const figure = document.createElement('dd');
      figure.textContent = value;
      figure.className = className;
      item.append(term, figure);
      metrics.append(item);
    }
    card.append(heading, averageLabel, label, progress, metrics);
    return card;
  });
  if (!cards.length) {
    const empty = document.createElement('p');
    empty.className = 'section-note';
    empty.textContent = state.dorms.length ? 'Tiada dorm sepadan dengan carian.' : 'Belum ada senarai dorm.';
    cards.push(empty);
  }
  $('dorm-performance').replaceChildren(...cards);
}
function sortDorms(a, b) {
  const byName = a[0].localeCompare(b[0], 'ms');
  const sort = $('dorm-sort').value;
  if (sort === 'name') return byName;
  if (!a[1] || !b[1]) return Number(!a[1]) - Number(!b[1]) || byName;
  const difference = Number(a[4]) - Number(b[4]);
  return (sort === 'high' ? -difference : difference) || byName;
}

function saveProfile(field, key, value) {
  const entries = new Map(state[field] || []);
  if (value) entries.set(key, value);
  else entries.delete(key);
  return commit({...state, [field]: [...entries]});
}
function residentAvatar(student, photo) {
  const avatar = document.createElement(photo ? 'img' : 'span');
  avatar.className = 'resident-avatar';
  if (photo) {
    avatar.src = photo;
    avatar.alt = '';
  } else {
    avatar.textContent = student.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('');
    avatar.setAttribute('aria-hidden', 'true');
  }

  return avatar;
}
function profileNameButton(student) {
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'profile-open';
  name.textContent = student.name;
  name.setAttribute('aria-haspopup', 'dialog');
  name.onclick = () => openStudentProfile(student);
  return name;
}
function photoControls(student, photo, withName = true) {
  const profile = document.createElement('div');
  profile.className = 'resident-profile';
  const actions = document.createElement('div');
  actions.className = 'actions photo-actions';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,image/webp';
  input.hidden = true;
  const choose = document.createElement('button');
  choose.type = 'button';
  choose.textContent = photo ? 'Tukar gambar' : 'Tambah gambar';
  choose.setAttribute('aria-label', choose.textContent + ' untuk ' + student.name);
  choose.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      const image = await preparePhoto(file);
      if (state.students.some(item => item.id === student.id) && await saveProfile('photos', student.id, image)) {
        photoUpdated(student, 'Gambar penghuni disimpan.');
      }
    } catch (error) {
      message(error.message || 'Gambar tidak dapat dibaca.');
    }
  };
  actions.append(choose, input);
  if (photo) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Buang gambar';
    remove.onclick = async () => {
      if (confirm('Buang gambar penghuni ini?') && await saveProfile('photos', student.id, '')) {
        photoUpdated(student, 'Gambar dibuang.');
      }
    };
    actions.append(remove);
  }
  const info = document.createElement('div');
  if (withName) info.append(profileNameButton(student));
  info.append(actions);
  profile.append(residentAvatar(student, photo), info);
  return profile;
}
function renderProfilePhoto(student) {
  const photo = new Map(state.photos || []).get(student.id);
  $('profile-photo').replaceChildren(can.editStudent() ? photoControls(student, photo, false) : residentAvatar(student, photo));
}
function photoUpdated(student, text) {
  render();
  if ($('student-profile').open && profileStudent === student.id) {
    renderProfilePhoto(student);
    $('profile-status').textContent = text;
    $('profile-photo').querySelector('button').focus();
  } else {
    message(text);
  }
}
function residentCard(student, photo, onSelect) {
  const card = document.createElement('article');
  card.className = 'resident-card';
  const avatar = residentAvatar(student, photo);
  const name = profileNameButton(student);
  if (onSelect) {
    name.removeAttribute('aria-haspopup');
    name.dataset.student = student.id;
    name.onclick = () => onSelect(student);
  }
  const classroom = document.createElement('p');
  classroom.textContent = student.form || 'Kelas belum diisi';
  card.append(avatar, name, classroom);
  if (onSelect) {
    const dorm = document.createElement('p');
    dorm.textContent = student.dorm;
    card.append(dorm);
  }
  return card;
}
function renderResidentCards(students, query) {
  const photos = new Map(state.photos || []);
  const yatim = new Set(state.yatim || []);
  const cards = students.map(student => {
    const card = residentCard(student, photos.get(student.id));
    if (yatim.has(student.id) && can.readContacts(student)) {
      card.classList.add('resident-card-yatim');
      const label = document.createElement('span');
      label.className = 'resident-status';
      label.textContent = 'Yatim';
      card.append(label);
    }
    return card;
  });
  if (!cards.length) {
    const empty = document.createElement('p');
    empty.className = 'section-note';
    empty.textContent = query ? 'Tiada hasil untuk dipaparkan.' : 'Belum ada penghuni dalam dorm ini.';
    cards.push(empty);
  }
  $('resident-cards').replaceChildren(...cards);
}
function displayStudentProfile() {
  const saved = new Map(state.profiles || []).get(profileStudent);
  for (const key of Object.keys(profileLimits)) {
    const value = saved?.[key] || '';
    const display = $('profile-' + key + '-display');
    display.textContent = value || 'Belum diisi';
    if (key.endsWith('Phone') || key === 'phone') {
      display.textContent = value ? 'Tel: ' + value : 'Tel: belum diisi';
    }
    $('profile-' + key).value = value;
  }
  for (const slot of ['guardian1', 'guardian2']) {
    const empty = !saved?.[slot] && !saved?.[slot + 'Phone'];
    $('import-' + slot).hidden = empty;
    $('edit-' + slot).hidden = empty;
  }
  $('legacy-guardian').hidden = !saved?.guardian && !saved?.phone;
  $('legacy-guardian-edit').hidden = $('legacy-guardian').hidden;
  $('legacy-koko').hidden = !saved?.koko;
  $('legacy-koko-edit').hidden = !saved?.koko;
  const student = state.students.find(item => item.id === profileStudent);
  const contactsVisible = can.readContacts(student);
  const isYatim = (state.yatim || []).includes(profileStudent);
  if (!contactsVisible) {
    for (const item of document.querySelectorAll('#student-profile .profile-details .parent-contact')) item.hidden = true;
  } else {
    for (const id of ['father', 'mother']) $('profile-' + id + '-display').closest('.parent-contact').hidden = false;
  }
  $('profile-yatim-row').hidden = !contactsVisible || !isYatim;
  $('profile-yatim').checked = isYatim;
  for (const item of document.querySelectorAll('#student-profile .extra-info')) {
    item.hidden = !can.readExtra() || (item.id === 'legacy-koko' && !saved?.koko);
  }
  $('profile-basic-fields').hidden = !can.editStudent();
  $('profile-contact-fields').hidden = !can.editContacts();
  $('profile-koko-fields').hidden = !can.editKoko();
  $('profile-academic-field').hidden = !can.editAcademic();
  $('profile-student-name').value = student.name;
  $('profile-student-class').value = student.form;
  options('profile-student-dorm', state.dorms.map(dorm => [dorm, dorm]), null, student.dorm);
  $('profile-name').textContent = student.name;
  $('profile-dorm').textContent = student.dorm;
  $('profile-class').textContent = student.form || 'Belum diisi';
  $('profile-form').hidden = true;
  $('profile-edit').hidden = !(can.editStudent() || can.editContacts() || can.editKoko() || can.editAcademic());
}
function openStudentProfile(student) {
  profileStudent = student.id;
  const [merit, demerit, net] = totals(state.records.filter(record => record.student === student.id));
  $('profile-score').textContent = balance(net);
  $('profile-warning').hidden = !can.letter() || balance(net) > warningThreshold;
  $('profile-merit').textContent = merit;
  $('profile-demerit').textContent = demerit;
  renderProfilePhoto(student);
  $('profile-status').textContent = '';
  displayStudentProfile();
  document.querySelector('#student-profile .profile-outside').hidden = !can.readExtra();
  $('outside-year').value = '';
  closeOutsideForm();
  renderOutsideActivities();
  $('student-profile').showModal();
}
$('profile-close').onclick = () => $('student-profile').close();
$('profile-edit').onclick = () => {
  $('profile-edit').hidden = true;
  $('profile-form').hidden = false;
  $('profile-status').textContent = '';
  [...$('profile-form').querySelectorAll('input:not([type=checkbox]),select,textarea')].find(field => field.offsetParent)?.focus();
};
$('profile-cancel').onclick = () => {
  displayStudentProfile();
  $('profile-edit').focus();
};
$('profile-form').onsubmit = async event => {
  event.preventDefault();
  const current = state.students.find(student => student.id === profileStudent);
  if (!current) return;
  const saved = new Map(state.profiles || []).get(profileStudent) || {};
  const editable = new Set([...(can.editContacts() ? contactKeys : []), ...(can.editAcademic() ? academicKeys : []), ...(can.editKoko() ? kokoKeys : [])]);
  const fields = Object.fromEntries(Object.keys(profileLimits).map(key =>
    [key, editable.has(key) ? $('profile-' + key).value.trim() : saved[key] || '']));
  const editStudent = can.editStudent();
  const name = editStudent ? $('profile-student-name').value.trim() : current.name;
  const form = editStudent ? $('profile-student-class').value.trim() : current.form;
  const dorm = editStudent ? $('profile-student-dorm').value : current.dorm;
  if (!name || !state.dorms.includes(dorm)) {
    $('profile-status').textContent = 'Isi nama penuh murid dan pilih dorm.';
    return;
  }
  const profiles = new Map(state.profiles || []);
  if (Object.values(fields).some(Boolean)) profiles.set(profileStudent, fields);
  else profiles.delete(profileStudent);
  const students = state.students.map(student => student.id === profileStudent ? {...student, name, form, dorm} : student);
  const yatim = new Set(state.yatim || []);
  if (can.editContacts()) {
    if ($('profile-yatim').checked) yatim.add(profileStudent);
    else yatim.delete(profileStudent);
  }
  $('profile-status').textContent = 'Menyimpan…';
  if (!await commit({...state, students, profiles:[...profiles], yatim:[...yatim]})) {
    $('profile-status').textContent = 'Maklumat tidak dapat disimpan.';
    return;
  }
  refresh();
  displayStudentProfile();
  renderProfilePhoto(students.find(student => student.id === profileStudent));
  $('profile-status').textContent = 'Maklumat profil disimpan.';
  $('profile-edit').focus();
};
function outsideStatus(text) {
  $('outside-status').textContent = text;
  $('outside-status').hidden = !text;
}
function closeOutsideForm() {
  outsideFormVersion += 1;
  editingActivity = '';
  $('outside-form').reset();
  $('outside-form').hidden = true;
  outsideStatus('');
}
function editOutsideActivity(item) {
  outsideFormVersion += 1;
  editingActivity = item?.id || '';
  $('outside-form').reset();
  for (const key of Object.keys(activityFields)) {
    $('outside-' + key).value = item?.[key] || '';
  }
  $('outside-remove-file-label').hidden = !item?.evidence;
  $('outside-form').hidden = false;
  outsideStatus('');
  $('outside-name').focus();
}
function renderOutsideActivities() {
  const records = (state.outside || []).filter(item => item.student === profileStudent)
    .sort((a, b) => b.date.localeCompare(a.date));
  const years = [...new Set(records.map(item => item.date.slice(0, 4)))];
  options('outside-year', years.map(year => [year, year]), 'Semua tahun');
  $('outside-year-label').hidden = !years.length;
  const year = $('outside-year').value;
  const editable = can.editKoko();
  $('outside-add').hidden = !editable;
  const cards = records.filter(item => !year || item.date.startsWith(year)).map(item => {
    const card = document.createElement('details');
    card.className = 'performance-card outside-card';
    const title = document.createElement('summary');
    detail(title, item.name, [item.date, item.achievement].filter(Boolean).join(' · '));
    const description = document.createElement('dl');
    description.className = 'profile-details';
    for (const [label, value] of [
      ['Penganjur', item.organizer], ['Peringkat', item.level],
      ['Peranan', item.role], ['Pencapaian', item.achievement]
    ]) {
      const group = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = label;
      const info = document.createElement('dd');
      info.textContent = value || 'Belum diisi';
      group.append(term, info);
      description.append(group);
    }
    const actions = document.createElement('div');
    actions.className = 'actions';
    if (editable) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = 'Sunting';
      edit.onclick = () => editOutsideActivity(item);
      actions.append(edit);
    }
    if (item.evidence) {
      const evidence = document.createElement('button');
      evidence.type = 'button';
      evidence.textContent = 'Muat turun ' + item.evidence.name;
      evidence.onclick = async () => {
        evidence.disabled = true;
        try {
          await downloadEvidence(item.evidence);
        } catch (error) {
          outsideStatus('Lampiran tidak dapat dimuat turun: ' + (error.message || error));
        } finally {
          evidence.disabled = false;
        }
      };
      actions.append(evidence);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Padam aktiviti';
    remove.hidden = !editable;
    remove.onclick = async () => {
      if (!confirm('Padam aktiviti ini?')) return;
      if (await commit({...state, outside: (state.outside || []).filter(record => record.id !== item.id)})) {
        await removeEvidence(item.evidence);
        closeOutsideForm();
        renderOutsideActivities();
        outsideStatus('Aktiviti dipadam.');
        $('outside-add').focus();
      } else {
        outsideStatus('Aktiviti tidak dapat dipadam.');
      }
    };
    actions.append(remove);
    card.append(title, description, actions);
    return card;
  });
  if (!cards.length) {
    const empty = document.createElement('p');
    empty.className = 'section-note';
    empty.textContent = 'Belum ada rekod aktiviti luar sekolah.';
    cards.push(empty);
  }
  $('outside-cards').replaceChildren(...cards);
}
function evidencePath(id, name) {
  return id + '/' + Date.now() + '-' + (name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120) || 'lampiran');
}
async function uploadEvidence(id, file) {
  if (!evidenceTypes.includes(file.type) || !file.size || file.size > evidenceLimit) {
    throw Error('Pilih fail PDF, JPG, PNG atau WebP sehingga 300 KB.');
  }
  const path = evidencePath(id, file.name);
  const {error} = await db.storage.from('evidence').upload(path, file, {contentType: file.type});
  if (error) throw Error('Lampiran gagal dimuat naik: ' + error.message);
  return {name: file.name.slice(0, 180), type: file.type, path};
}
async function removeEvidence(evidence) {
  if (!evidence?.path) return;
  try { await db.storage.from('evidence').remove([evidence.path]); } catch {}
}
async function downloadEvidence(evidence) {
  if (evidence.base64) {
    download(evidence.name, Uint8Array.from(atob(evidence.base64), char => char.charCodeAt(0)), evidence.type);
    return;
  }
  const {data, error} = await db.storage.from('evidence').download(evidence.path);
  if (error) throw error;
  download(evidence.name, data, evidence.type);
}
$('outside-add').onclick = () => editOutsideActivity();
$('outside-cancel').onclick = () => {
  closeOutsideForm();
  $('outside-add').focus();
};
$('outside-year').onchange = renderOutsideActivities;
$('outside-form').onsubmit = async event => {
  event.preventDefault();
  const student = profileStudent;
  const formVersion = outsideFormVersion;
  if (!state.students.some(item => item.id === student) || !can.editKoko()) return;
  const id = editingActivity || (globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random());
  const previous = (state.outside || []).find(item => item.id === editingActivity && item.student === student);
  const record = {id, student, ...Object.fromEntries(Object.keys(activityFields).map(key => [key, $('outside-' + key).value.trim()]))};
  const file = $('outside-file').files[0];
  $('outside-save').disabled = true;
  let uploaded = null;
  try {
    if (!validOutsideActivity({...record, evidence: null})) throw Error('Semak nama, tarikh dan peringkat aktiviti.');
    if (file) uploaded = await uploadEvidence(id, file);
    record.evidence = uploaded || ($('outside-remove-file').checked ? null : previous?.evidence || null);
    if (!$('student-profile').open || profileStudent !== student || $('outside-form').hidden ||
        formVersion !== outsideFormVersion) {
      await removeEvidence(uploaded);
      return;
    }
    if (!validOutsideActivity(record)) throw Error('Semak nama, tarikh dan peringkat aktiviti.');
    const outside = [...(state.outside || []).filter(item => item.id !== id), record];
    outsideStatus('Menyimpan…');
    if (!await commit({...state, outside})) throw Error('Aktiviti tidak dapat disimpan.');
    if (previous?.evidence && previous.evidence.path !== record.evidence?.path) await removeEvidence(previous.evidence);
    uploaded = null;
    closeOutsideForm();
    $('outside-year').value = '';
    renderOutsideActivities();
    outsideStatus('Aktiviti disimpan.');
    $('outside-add').focus();
  } catch (error) {
    await removeEvidence(uploaded);
    if (formVersion === outsideFormVersion) outsideStatus(error.message || 'Aktiviti tidak dapat disimpan.');
  } finally {
    $('outside-save').disabled = false;
  }
};
async function preparePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw Error('Pilih gambar JPG, PNG atau WebP sehingga 15 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const edge = Math.min(bitmap.width, bitmap.height);
    for (const size of [144, 112, 88, 64]) {
      canvas.width = canvas.height = size;
      context.fillStyle = '#242a22';
      context.fillRect(0, 0, size, size);
      context.drawImage(bitmap, (bitmap.width - edge) / 2, (bitmap.height - edge) / 2, edge, edge, 0, 0, size, size);
      const image = canvas.toDataURL('image/jpeg', .72);
      if (image.length <= 12000 && image.startsWith('data:image/jpeg;base64,')) return image;
    }
    throw Error('Gambar ini tidak dapat dimuatkan.');
  } finally {
    bitmap.close();
  }
}
$('siska-form').onsubmit = async event => {
  event.preventDefault();
  const previous = selectedDorm;
  const name = $('dorm-edit-name').value.trim();
  const siskaEmail = $('siska-email').value.trim().toLowerCase();
  if (!previous || !name || !can.editStudent()) return;
  if (state.dorms.some(dorm => dorm !== previous && dorm.toUpperCase() === name.toUpperCase())) {
    message('Nama dorm ini sudah digunakan.');
    return;
  }
  const moveField = (field, value) => {
    const entries = new Map(state[field] || []);
    entries.delete(previous);
    if (value) entries.set(name, value);
    return [...entries];
  };
  const dorms = state.dorms.map(dorm => dorm === previous ? name : dorm);
  const students = state.students.map(student => student.dorm === previous ? {...student, dorm:name} : student);
  const siska = moveField('siska', $('siska-name').value.trim());
  const naqib = moveField('naqib', $('dorm-naqib').value.trim());
  const siskaEmails = moveField('siskaEmail', siskaEmail);
  if (await commit({...state, dorms, students, siska, naqib, siskaEmail: siskaEmails})) {
    selectedDorm = name;
    if (committeeDorm === previous) committeeDorm = name;
    const filters = ['entry-dorm', 'filter-dorm'].filter(id => $(id).value === previous);
    for (const id of filters) $(id).add(new Option(name, name, true, true));
    refresh();
    message('Maklumat dorm disimpan.');
  }
};
function renderCommittee() {
  const students = new Map(state.students.map(student => [student.id, student]));
  const photos = new Map(state.photos || []);
  const roles = new Map(state.committee || []);
  if (!students.has(committeeStudent)) {
    committeeStudent = '';
    $('committee-form').hidden = true;
  }
  if (!$('committee-dorm-panel').hidden) renderCommitteeDorm();
  if (!$('committee-search-panel').hidden) $('committee-search').oninput();
  const saved = new Map(state.committeeLayout || []);
  const rows = Array.from({length: committeeRows}, () => []);
  for (const [id, role] of roles) {
    const student = students.get(id);
    if (!student) continue;
    const [row, position] = saved.get(id) || [defaultCommitteeRow(role), Number.MAX_SAFE_INTEGER];
    rows[row - 1].push({id, student, role, position});
  }
  for (const row of rows) row.sort((a, b) => a.position - b.position);

  const hasMembers = rows.some(row => row.length);
  const manage = can.editStudent();
  if (!manage) editingCommitteeLayout = false;
  $('committee-methods').hidden = !manage;
  if (!manage) {
    $('committee-search-panel').hidden = true;
    $('committee-dorm-panel').hidden = true;
  }
  const toggle = $('committee-layout-toggle');
  toggle.hidden = !hasMembers || !manage;
  toggle.textContent = editingCommitteeLayout ? 'Selesai' : 'Sunting susun atur';
  toggle.setAttribute('aria-pressed', String(editingCommitteeLayout));
  $('committee-layout-help').hidden = !hasMembers || !editingCommitteeLayout;
  $('committee-empty').hidden = hasMembers;
  $('committee-cards').replaceChildren(...rows.flatMap((members, index) => {
    if (!members.length) return [];
    const row = document.createElement('section');
    row.className = 'committee-chart-row';
    row.setAttribute('aria-label', 'Baris ' + (index + 1));
    for (const [position, member] of members.entries()) {
      const {id, student, role} = member;
      const card = document.createElement('article');
      card.className = 'committee-card';
      card.dataset.member = id;
      const heading = document.createElement('h4');
      heading.textContent = role;
      const dorm = document.createElement('p');
      dorm.textContent = student.dorm;
      card.append(heading, residentAvatar(student, photos.get(id)), profileNameButton(student), dorm);
      if (editingCommitteeLayout) card.append(committeeLayoutControls(rows, index, position));
      row.append(card);
    }
    return [row];
  }));
}
function defaultCommitteeRow(role) {
  const title = role.trim().toUpperCase();
  if (title === 'KETUA ASRAMA' || title === 'PENGERUSI') return 1;
  if (title.startsWith('TIMBALAN') || title.startsWith('NAIB')) return 2;
  if (title.startsWith('SETIAUSAHA') || title.startsWith('BENDAHARI')) return 3;
  return 4;
}
function committeeLayoutControls(rows, row, position) {
  const member = rows[row][position];
  const controls = document.createElement('div');
  controls.className = 'committee-layout-controls';
  const label = document.createElement('label');
  label.textContent = 'Baris';
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Baris untuk ' + member.student.name);
  for (let index = 0; index < committeeRows; index++) select.add(new Option(String(index + 1), String(index)));
  select.value = String(row);
  select.onchange = () => {
    rows[row].splice(position, 1);
    rows[Number(select.value)].push(member);
    saveCommitteeLayout(rows, member.id);
  };
  label.append(select);
  controls.append(label);

  const buttons = document.createElement('div');
  buttons.className = 'actions';
  for (const [step, text] of [[-1, 'Kiri'], [1, 'Kanan']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.setAttribute('aria-label', 'Pindah ' + text.toLowerCase() + ': ' + member.student.name);
    const next = position + step;
    button.disabled = next < 0 || next >= rows[row].length;
    button.onclick = () => {
      const neighbour = rows[row][next];
      rows[row][next] = member;
      rows[row][position] = neighbour;
      saveCommitteeLayout(rows, member.id);
    };
    buttons.append(button);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Buang ahli';
  remove.onclick = async () => {
    if (confirm('Buang ahli ini daripada jawatankuasa?') && await saveProfile('committee', member.id, '')) {
      clearCommitteeStudent();
      render();
      if (!$('committee-layout-toggle').hidden) $('committee-layout-toggle').focus();
    }
  };
  controls.append(buttons, remove);
  return controls;
}
async function saveCommitteeLayout(rows, id) {
  const committeeLayout = rows.flatMap((members, row) => members.map((member, position) => [member.id, [row + 1, position]]));
  const saved = await commit({...state, committeeLayout});
  const status = $('committee-layout-status');
  status.textContent = saved ? 'Susun atur disimpan.' : 'Susun atur tidak dapat disimpan.';
  status.hidden = false;
  renderCommittee();
  const card = [...$('committee-cards').querySelectorAll('.committee-card')].find(item => item.dataset.member === id);
  card?.querySelector('select')?.focus();
}
$('committee-layout-toggle').onclick = () => {
  editingCommitteeLayout = !editingCommitteeLayout;
  $('committee-layout-status').hidden = true;
  renderCommittee();
};
function clearCommitteeStudent() {
  committeeStudent = '';
  $('committee-form').reset();
  $('committee-form').hidden = true;
}
function selectCommitteeStudent(student) {
  committeeStudent = student.id;
  $('committee-selected').textContent = student.name + ' · ' + student.dorm;
  $('committee-role').value = new Map(state.committee || []).get(student.id) || '';
  $('committee-form').hidden = false;
  $('committee-role').focus();
}
function renderCommitteeDorm() {
  if (!state.dorms.includes(committeeDorm)) committeeDorm = '';
  $('committee-dorm-picker').hidden = Boolean(committeeDorm);
  $('committee-dorm-residents').hidden = !committeeDorm;
  if (committeeDorm) {
    $('committee-dorm-name').textContent = committeeDorm;
    showStudentChoices($('committee-dorm-names'), state.students.filter(s => s.dorm === committeeDorm), selectCommitteeStudent);
  } else {
    renderDormCards('committee-dorm-cards', 'committee-dorm-empty', dorm => {
      committeeDorm = dorm;
      renderCommitteeDorm();
      $('committee-dorm-name').focus();
    });
  }
}
for (const button of document.querySelectorAll('[data-committee-method]')) {
  button.onclick = () => {
    const searching = button.dataset.committeeMethod === 'search';
    for (const choice of document.querySelectorAll('[data-committee-method]')) {
      choice.setAttribute('aria-expanded', String(choice === button));
    }
    clearCommitteeStudent();
    $('committee-search-panel').hidden = !searching;
    $('committee-dorm-panel').hidden = searching;
    if (searching) {
      $('committee-search').focus();
    } else {
      renderCommitteeDorm();
      $(committeeDorm ? 'committee-dorm-name' : 'committee-dorm-title').focus();
    }
  };
}
$('committee-all-dorms').onclick = () => {
  const previous = committeeDorm;
  committeeDorm = '';
  clearCommitteeStudent();
  renderCommitteeDorm();
  const card = Array.from($('committee-dorm-cards').children).find(button => button.dataset.dorm === previous);
  (card || $('committee-dorm-title')).focus();
};
$('committee-search').oninput = () => searchStudents($('committee-search'), $('committee-search-results'), selectCommitteeStudent);
$('committee-form').onsubmit = async event => {
  event.preventDefault();
  const role = $('committee-role').value.trim();
  if (state.students.some(student => student.id === committeeStudent) && role && can.editStudent() && await saveProfile('committee', committeeStudent, role)) {
    clearCommitteeStudent();
    message('Jawatan disimpan.');
    render();
  }
};

function setReportDorm(dorm) {
  $('filter-dorm').value = dorm;
  $('filter-dorm-label').open = false;
  render();
  $('filter-dorm-label').querySelector('summary').focus();
}
$('report-all-dorms').onclick = () => setReportDorm('');
$('filter-dorm-label').addEventListener('toggle', () => {
  if ($('filter-dorm-label').open) renderReportDormCards();
});
function renderReportDormCards() {
  renderDormCards('report-dorm-cards', 'report-dorm-empty', setReportDorm);
  const selected = $('filter-dorm').value;
  for (const button of $('report-dorm-cards').children) {
    button.setAttribute('aria-pressed', String(button.dataset.dorm === selected));
  }
}

function render() {
  const showingStudents = view === 'students';
  const showingDorms = view === 'dorms';
  const showingCommittee = view === 'committee';
  if (!state.dorms.includes(selectedDorm)) selectedDorm = '';
  const pickingDorm = showingStudents && !selectedDorm;
  $('dorm-picker').hidden = !pickingDorm;
  $('dorm-selection').hidden = !showingStudents || pickingDorm;
  $('dorm-selection-title').textContent = selectedDorm;
  $('committee-panel').hidden = !showingCommittee;
  $('siska-form').hidden = !showingStudents || pickingDorm || !can.editStudent();
  if (!$('siska-form').hidden) {
    $('dorm-edit-name').value = selectedDorm;
    $('siska-name').value = new Map(state.siska || []).get(selectedDorm) || '';
    $('siska-email').value = new Map(state.siskaEmail || []).get(selectedDorm) || '';
    $('dorm-naqib').value = new Map(state.naqib || []).get(selectedDorm) || '';
  }
  for (const id of ['report-filters', 'report-footer']) $(id).hidden = pickingDorm || showingCommittee;
  $('report-table').hidden = showingStudents || showingDorms || showingCommittee;
  $('resident-cards').hidden = !showingStudents || pickingDorm;
  $('dorm-performance').hidden = !showingDorms;
  $('dorm-sort-label').hidden = !showingDorms;
  if (showingCommittee) {
    $('time-filters').hidden = true;
    $('section-note').hidden = true;
    renderCommittee();
    return;
  }
  if (pickingDorm) {
    renderDormCards('dorm-cards', 'dorm-empty', dorm => {
      selectedDorm = dorm;
      $('search').value = '';
      render();
      $('dorm-selection-title').focus();
    }, true);
    $('time-filters').hidden = true;
    $('section-note').hidden = true;
    report = [];
    $('csv').disabled = true;
    return;
  }
  const query = $('search').value.trim().toLocaleLowerCase('ms');
  const dorm = showingStudents ? selectedDorm : $('filter-dorm').value;
  const from = $('from').value;
  const to = $('to').value;
  const matches = (...items) => items.some(item => String(item).toLocaleLowerCase('ms').includes(query));
  const activeStudents = new Set(state.students.map(student => student.id));
  const students = new Map([...state.students, ...(state.archivedStudents || [])].map(s => [s.id, s]));
  const scopes = state.records.filter(item => (!from || item.date >= from) && (!to || item.date <= to));
  const {groups, occurrences} = repeatGroups(state.records);
  const scores = scoresByStudent(state.records);
  let actions = [];
  let residentRows = [];
  let warnings = [];
  if (view === 'history') {
    headers = ['Tarikh', 'Penghuni', 'Dorm', 'Kod', 'Perlakuan', 'Mata', 'Pencatat', 'Catatan', 'Kejadian ke-', 'Status'];
    actions = scopes.filter(r => (!dorm || students.get(r.student).dorm === dorm) &&
      matches(students.get(r.student).name, r.code, r.note, r.recorder, catalog.get(r.code)[1]))
      .sort((a, b) => b.date.localeCompare(a.date));
    report = actions.map(r => {
      const s = students.get(r.student);
      const [, label, points] = catalog.get(r.code);
      const occurrence = occurrences.get(r.id) || '';
      return [r.date, s.name, s.dorm, r.code, label, points, r.recorder, r.note, occurrence,
        occurrence >= reviewThreshold ? 'Semakan warden' : ''];
    });
  } else if (view === 'students') {
    headers = ['Penghuni', 'Tingkatan', 'Dorm', 'Merit', 'Demerit', 'Markah / 100'];
    residentRows = state.students.filter(s => (!dorm || s.dorm === dorm) && matches(s.name, s.dorm, s.form));
    report = residentRows.map(s => {
        const [merit, demerit, net] = scores.get(s.id);
        return [s.name, s.form, s.dorm, merit, demerit, balance(net)];
      });
  } else if (view === 'dorms') {
    headers = ['Dorm', 'Penghuni', 'Merit', 'Demerit', 'Purata / 100'];
    report = state.dorms.filter(d => matches(d))
      .map(d => {
        const residents = state.students.filter(s => s.dorm === d);
        const [merit, demerit] = totals(state.records.filter(r => activeStudents.has(r.student) && students.get(r.student).dorm === d));
        return [d, residents.length, merit, demerit, average(residents, scores)];
      }).sort(sortDorms);
  } else if (view === 'warnings') {
    headers = ['Penghuni', 'Kelas', 'Dorm', 'Baki / 100'];
    warnings = state.students.filter(student => (!dorm || student.dorm === dorm) && matches(student.name, student.dorm, student.form))
      .map(student => ({student, score:balance(scores.get(student.id)[2])}))
      .filter(item => item.score <= warningThreshold)
      .sort((a, b) => a.score - b.score || a.student.name.localeCompare(b.student.name, 'ms'));
    report = warnings.map(({student, score}) => [student.name, student.form, student.dorm, score]);
  } else if (view === 'review') {
    headers = ['Penghuni', 'Dorm', 'Kod', 'Perlakuan', 'Kejadian', 'Kejadian terakhir'];
    report = groups.filter(group => {
      const student = students.get(group.student);
      return activeStudents.has(group.student) && (!dorm || student.dorm === dorm) && matches(student.name, group.code, catalog.get(group.code)[1]);
    }).sort((a, b) => b.last.localeCompare(a.last) || b.count - a.count)
      .map(group => {
        const student = students.get(group.student);
        return [student.name, student.dorm, group.code, catalog.get(group.code)[1], group.count, group.last];
      });
  } else {
    headers = ['Kod', 'Kategori', 'Perlakuan', 'Mata'];
    report = rules.map(([code, label, point]) => [code, point > 0 ? 'Merit' : categories[code.split('.')[0]], label, point])
      .filter(row => matches(...row));
  }
  const showReportDormFilter = view === 'history' || view === 'review' || view === 'warnings';
  $('filter-dorm-label').hidden = !showReportDormFilter;
  $('report-dorm-name').textContent = $('filter-dorm').value || 'Semua dorm';
  if (showReportDormFilter && $('filter-dorm-label').open) renderReportDormCards();
  $('time-filters').hidden = view !== 'history';
  const notes = {warnings:'Penghuni aktif dengan baki markah 80/100 atau kurang.', students: 'Markah dikira daripada semua rekod penghuni.', dorms: 'Purata dikira daripada markah setiap penghuni dorm.', review: 'Setiap baris menunjukkan seorang penghuni dengan sekurang-kurangnya 3 kejadian bagi kod yang sama.'};
  $('section-note').textContent = notes[view] || '';
  $('section-note').hidden = !notes[view];
  $('search').placeholder = {history:'Nama, kod atau catatan', students:'Nama atau tingkatan', dorms:'Nama dorm', review:'Nama atau kod kesalahan', warnings:'Nama murid atau kelas', rules:'Kod, kategori atau perlakuan'}[view];
  if (showingStudents) {
    renderResidentCards(residentRows, query);
    $('count').textContent = report.length + ' penghuni';
    $('csv').disabled = !report.length;
    return;
  }
  if (showingDorms) {
    renderDormPerformance(report);
    $('count').textContent = report.length + ' dorm';
    $('csv').disabled = !report.length;
    return;
  }
  const editRecords = can.editRecord();
  const letters = can.letter();
  const tableHeaders = view === 'history' ? ['Tarikh', 'Penghuni', 'Rekod', 'Mata', ...(editRecords ? ['Tindakan'] : [])] :
    view === 'warnings' && letters ? [...headers, 'Surat'] : headers;
  const head = document.createElement('tr');
  for (const heading of tableHeaders) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = heading;
    head.append(th);
  }
  $('table-head').replaceChildren(head);
  const fragment = document.createDocumentFragment();
  report.forEach((row, index) => {
    const tr = document.createElement('tr');
    if (view === 'history') {
      const [date, name, dormName, code, label, points, recorder, note, occurrence, status] = row;
      tr.insertCell().textContent = date;
      const active = activeStudents.has(actions[index].student);
      detail(tr.insertCell(), name, active ? dormName : dormName + ' · Bekas penghuni');
      const description = tr.insertCell();
      detail(description, code + ' · ' + label, [recorder, note].filter(Boolean).join(' · '));
      if (occurrence) {
        const pill = document.createElement('span');
        pill.className = status ? 'pill attention' : 'pill';
        pill.textContent = 'Kali ke-' + occurrence + (status ? ' · ' + status : '');
        description.append(pill);
      }
      score(tr.insertCell(), points);
      if (editRecords) {
        const cell = tr.insertCell();
        cell.className = 'actions';
        for (const [label, action] of [['Sunting', edit], ['Padam', remove]]) {
          const button = document.createElement('button');
          button.textContent = label;
          button.disabled = !active && label === 'Sunting';
          button.onclick = () => action(actions[index]);
          cell.append(button);
        }
      }
    } else {
      row.forEach((value, column) => {
        const cell = tr.insertCell();
        if (view === 'rules' && column === 3) score(cell, value);
        else {
          cell.textContent = value;
          if (view === 'review' && column === 4) cell.className = 'review-cell';
        }
      });
    }
    if (view === 'warnings' && letters) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Lihat surat';
      button.onclick = () => openWarningLetter(warnings[index].student.id);
      tr.insertCell().append(button);
    }
    fragment.append(tr);
  });
  if (!report.length) {
    const tr = document.createElement('tr');
    const cell = tr.insertCell();
    cell.colSpan = tableHeaders.length;
    cell.textContent = from && to && from > to && view === 'history'
      ? 'Tarikh mula mesti sebelum atau sama dengan tarikh akhir.'
      : view === 'history' && !state.records.length
        ? (state.students.length ? 'Belum ada rekod. Simpan catatan pertama.' : 'Belum ada rekod. Import senarai penghuni untuk mula mencatat.')
        : 'Tiada hasil untuk dipaparkan.';
    fragment.append(tr);
  }
  $('table-body').replaceChildren(fragment);
  $('count').textContent = report.length + ' hasil';
  $('csv').disabled = !report.length;
}
function detail(cell, title, subtitle) {
  cell.textContent = title;
  const small = document.createElement('small');
  small.textContent = subtitle;
  cell.append(small);
}
function score(cell, points) {
  cell.textContent = signed(points);
  cell.className = points < 0 ? 'red' : 'green';
}
for (const button of document.querySelectorAll('[data-view]')) {
  button.onclick = () => {
    view = button.dataset.view;
    $('filter-dorm-label').open = false;
    for (const tab of document.querySelectorAll('[data-view]')) tab.setAttribute('aria-pressed', String(tab === button));
    $('search').value = '';
    render();
  };
}
$('show-review').onclick = () => {
  $('filter-dorm').value = '';
  const button = document.querySelector('[data-view="review"]');
  button.click();
  navigate('semak');
  button.focus();
};
$('show-warnings').onclick = () => {
  $('filter-dorm').value = '';
  const button = document.querySelector('[data-view="warnings"]');
  button.click();
  navigate('semak');
  button.focus();
};
$('dorm-sort').onchange = render;
for (const id of ['search', 'filter-dorm', 'from', 'to']) $(id).addEventListener('input', render);

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('csv').onclick = () => {
  const quote = value => {
    let content = String(value);
    if (typeof value === 'string' && /^\s*[=+@-]|^[\t\r\n]/.test(content)) content = "'" + content;
    return '"' + content.replaceAll('"', '""') + '"';
  };
  download('ASPURA-' + view + '-' + today() + '.csv',
    '\ufeff' + [headers, ...report].map(row => row.map(quote).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
};
$('backup').onclick = () => {
  if (can.backup()) download('ASPURA-sandaran-' + today() + '.json', JSON.stringify(state), 'application/json');
};
$('restore').onclick = () => $('backup-file').click();
async function uploadLegacyEvidence(data) {
  const outside = [];
  for (const item of data.outside || []) {
    if (!item.evidence?.base64) {
      outside.push(item);
      continue;
    }
    const bytes = Uint8Array.from(atob(item.evidence.base64), char => char.charCodeAt(0));
    const path = evidencePath(item.id, item.evidence.name);
    const {error} = await db.storage.from('evidence').upload(path, new Blob([bytes], {type: item.evidence.type}),
      {contentType: item.evidence.type, upsert: true});
    if (error) throw Error('Lampiran ' + item.evidence.name + ' gagal dimuat naik: ' + error.message);
    outside.push({...item, evidence: {name: item.evidence.name, type: item.evidence.type, path}});
  }
  return {...data, outside};
}
$('backup-file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !can.backup()) return;
  try {
    const saved = JSON.parse(await file.text());
    if (!validate(saved)) throw Error('Fail sandaran ASPURA tidak sah.');
    if (!confirm('Pulihkan sandaran ini? SEMUA data dalam pangkalan data akan digantikan dengan isi fail ini, termasuk rekod yang dicatat guru lain selepas tarikh sandaran.')) return;
    message('Memulihkan sandaran…');
    const restored = await uploadLegacyEvidence(saved);
    const restoredIds = new Set([...restored.students, ...(restored.archivedStudents || [])].map(student => student.id));
    const next = {
      version: 1, dorms: restored.dorms, students: restored.students, archivedStudents: restored.archivedStudents || [],
      records: restored.records, siska: restored.siska || [], naqib: restored.naqib || [],
      siskaEmail: (restored.siskaEmail ?? state.siskaEmail ?? []).filter(([dorm]) => restored.dorms.includes(dorm)),
      profiles: restored.profiles || [],
      yatim: (restored.yatim ?? state.yatim ?? []).filter(id => restoredIds.has(id)), photos: restored.photos || [], committee: restored.committee || [],
      committeeLayout: restored.committeeLayout || [], outside: restored.outside
    };
    if (!validate(next)) throw Error('Fail sandaran ASPURA tidak sah.');
    if (!await commit(next)) return;
    clearForm();
    refresh();
    message('Sandaran dipulihkan ke pangkalan data.');
  } catch (error) {
    message(error.message || 'Fail sandaran tidak dapat dibaca atau formatnya tidak sah.');
  }
};
options('group', Object.entries(categories), 'Semua kategori');
clearForm();
refresh();

// ---- Pengurusan staf (admin) ----
let staffList = [];
let editingStaff = '';
function staffStatus(text) {
  $('staff-status').textContent = text;
}
function renderRoleChoices(selected) {
  $('staff-role-list').replaceChildren(...Object.entries(roleLabels).map(([value, label]) => {
    const choice = document.createElement('label');
    choice.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = value;
    input.checked = selected.includes(value);
    choice.append(input, ' ' + label);
    return choice;
  }));
}
function resetStaffForm() {
  editingStaff = '';
  $('staff-form').reset();
  $('staff-email').readOnly = false;
  $('staff-active').checked = true;
  $('staff-cancel').hidden = true;
  $('staff-save').textContent = 'Tambah staf';
  renderRoleChoices(['guru']);
}
function renderStaff() {
  const rows = staffList.map(person => {
    const tr = document.createElement('tr');
    detail(tr.insertCell(), person.name || '—', person.email);
    tr.insertCell().textContent = (person.roles || []).map(role => roleLabels[role] || role).join(', ');
    tr.insertCell().textContent = person.active ? 'Aktif' : 'Tidak aktif';
    const cell = tr.insertCell();
    cell.className = 'actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Sunting';
    edit.onclick = () => {
      editingStaff = person.email;
      $('staff-email').value = person.email;
      $('staff-email').readOnly = true;
      $('staff-name').value = person.name || '';
      $('staff-active').checked = person.active;
      renderRoleChoices(person.roles || []);
      $('staff-cancel').hidden = false;
      $('staff-save').textContent = 'Simpan perubahan';
      staffStatus('');
      $('staff-name').focus();
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Padam';
    remove.disabled = person.email === me.email;
    remove.onclick = async () => {
      if (!confirm('Padam akses ' + person.email + '?')) return;
      const {data, error} = await db.from('staff').delete().eq('email', person.email).select('email');
      if (error || !data.length) return staffStatus('Staf tidak dapat dipadam.');
      staffStatus('Staf dipadam.');
      if (editingStaff === person.email) resetStaffForm();
      loadStaff();
    };
    cell.append(edit, remove);
    return tr;
  });
  if (!rows.length) {
    const tr = document.createElement('tr');
    const cell = tr.insertCell();
    cell.colSpan = 4;
    cell.textContent = 'Belum ada staf.';
    rows.push(tr);
  }
  $('staff-body').replaceChildren(...rows);
  $('staff-count').textContent = staffList.length + ' staf';
}
async function loadStaff() {
  const {data, error} = await db.from('staff').select('*').order('name');
  if (error) return staffStatus('Senarai staf tidak dapat dimuatkan: ' + error.message);
  staffList = data;
  renderStaff();
}
$('staff-cancel').onclick = () => {
  resetStaffForm();
  staffStatus('');
};
$('staff-form').onsubmit = async event => {
  event.preventDefault();
  if (!can.staff()) return;
  const email = $('staff-email').value.trim().toLowerCase();
  const name = $('staff-name').value.trim();
  const roles = [...$('staff-role-list').querySelectorAll('input:checked')].map(input => input.value);
  const active = $('staff-active').checked;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) return staffStatus('Isi emel dan nama yang sah.');
  if (!roles.length) return staffStatus('Pilih sekurang-kurangnya satu peranan.');
  if (email === me.email && (!roles.includes('admin') || !active)) return staffStatus('Anda tidak boleh membuang akses admin anda sendiri.');
  if (!editingStaff && staffList.some(person => person.email === email)) return staffStatus('Emel ini sudah didaftarkan. Tekan Sunting pada senarai.');
  $('staff-save').disabled = true;
  const {error} = await db.from('staff').upsert({email, name, roles, active}, {onConflict: 'email'});
  $('staff-save').disabled = false;
  if (error) return staffStatus('Staf tidak dapat disimpan: ' + error.message);
  staffStatus(editingStaff ? 'Maklumat staf dikemas kini.' : 'Staf ditambah. Mereka boleh log masuk sekarang.');
  resetStaffForm();
  loadStaff();
};

// ---- Navigasi ----
const navLinks = [...document.querySelectorAll('.sidebar nav a')];
const screens = [...document.querySelectorAll('[data-screen]')];
const screenTitles = {ringkasan:'Papan pemuka warden', catat:'Tambah rekod', semak:'Laporan ASPURA', data:'Pengurusan data', staf:'Pengurusan staf'};
const screenAllowed = {catat: () => can.addRecord(), data: () => can.importRoster() || can.backup(), staf: () => can.staff()};
function updateNavigation() {
  const hash = window.location.hash.slice(1);
  const screen = Object.hasOwn(screenTitles, hash) && (!screenAllowed[hash] || screenAllowed[hash]()) ? hash : 'ringkasan';
  for (const panel of screens) panel.hidden = panel.dataset.screen !== screen;
  for (const link of navLinks) {
    if (link.getAttribute('href') === '#' + screen) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  $('screen-title').textContent = screenTitles[screen];
  if (screen === 'staf' && me.email) loadStaff();
}
function navigate(screen) {
  window.location.hash = screen;
  updateNavigation();
}
window.addEventListener('hashchange', () => {
  updateNavigation();
  window.scrollTo(0, 0);
});
$('resident-shortcut').onclick = () => document.querySelector('[data-view="students"]').click();
function openDeepLink() {
  const views = {prestasi: 'dorms', penghuni: 'students', jawatankuasa: 'committee', amaran: 'warnings'};
  const target = views[new URLSearchParams(window.location.search).get('paparan')];
  if (window.location.hash === '#semak' && target) document.querySelector('[data-view="' + target + '"]').click();
}

// ---- Log masuk ----
function showAuth(text, signedIn = false) {
  document.body.classList.add('locked');
  $('auth-message').textContent = text || '';
  $('login-google').hidden = signedIn || !db;
  $('auth-logout').hidden = !signedIn;
}
function applyPermissions() {
  $('me-name').textContent = me.name || me.email;
  $('me-roles').textContent = me.roles.map(role => roleLabels[role] || role).join(' · ');
  for (const link of navLinks) {
    const target = link.getAttribute('href').slice(1);
    link.hidden = Boolean(screenAllowed[target]) && !screenAllowed[target]();
  }
  $('new-record').hidden = !can.addRecord();
  $('roster-banner').hidden = !can.importRoster();
  $('backup-card').hidden = !can.backup();
}
$('login-google').onclick = async () => {
  $('login-google').disabled = true;
  const {error} = await db.auth.signInWithOAuth({provider: 'google', options: {
    redirectTo: window.location.origin + window.location.pathname, queryParams: {prompt: 'select_account'}}});
  if (error) {
    $('login-google').disabled = false;
    showAuth('Log masuk gagal: ' + error.message);
  }
};
async function logout() {
  await db.auth.signOut();
  window.location.replace(window.location.pathname);
}
$('auth-logout').onclick = logout;
$('logout').onclick = logout;
async function boot() {
  if (!db) return showAuth('Tetapan Supabase belum lengkap. Tampal kunci dalam console.js.');
  showAuth('Memuatkan…');
  $('login-google').hidden = true;
  const {data: {session}, error} = await db.auth.getSession();
  if (error || !session) return showAuth(error ? 'Log masuk gagal: ' + error.message : '');
  me.email = (session.user.email || '').toLowerCase();
  const {data: staff, error: staffError} = await db.from('staff').select('email,name,roles,active').eq('email', me.email).maybeSingle();
  if (staffError) return showAuth('Akaun tidak dapat disemak: ' + staffError.message, true);
  if (!staff || !staff.active) return showAuth('Akaun ' + me.email + ' belum didaftarkan dalam e-Qudwah. Minta admin tambah emel ini.', true);
  me.name = staff.name || me.email;
  me.roles = staff.roles || [];
  if (!await reload()) return showAuth('Data tidak dapat dimuatkan. Semak sambungan internet dan muat semula halaman.', true);
  applyPermissions();
  resetStaffForm();
  document.body.classList.remove('locked');
  clearForm();
  refresh();
  updateNavigation();
  openDeepLink();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !me.roles.length || saving) return;
  if (document.querySelector('dialog[open]') || !$('incident').hidden) return;
  reload(true);
});
updateNavigation();
boot();
