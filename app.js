const byId = id => document.getElementById(id);
const storageKey = 'dagsplan.tasks.v1';
const dateFormat = new Intl.DateTimeFormat('da-DK', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDate = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short' });
const monthFormat = new Intl.DateTimeFormat('da-DK', { month: 'short' });
const priorityNames = { high: 'Høj', normal: 'Normal', low: 'Lav' };
const views = { overview: 'Overblik', today: 'I dag', upcoming: 'Kommende', all: 'Alle opgaver' };
const dialog = byId('editor');
const form = byId('task-form');
let view = 'overview';
let filter = 'all';
let editingId;
let undoTask;
let toastTimer;

function dateKey(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => index === 0 ? part : String(part).padStart(2, '0')).join('-');
}

function parseDate(date) {
  return new Date(date + 'T12:00:00');
}

function taskId() {
  return globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
}

function initialTasks() {
  const examples = [
    ['Planlæg næste uge', 'Personligt', 0, 'high', false],
    ['Besvar de vigtigste mails', 'Arbejde', 0, 'normal', false],
    ['Køb ind til aftensmad', 'Praktisk', 0, 'normal', false],
    ['Book tid til tandlægen', 'Personligt', 2, 'low', false],
    ['Send udkast til gennemgang', 'Arbejde', 4, 'high', false],
    ['Lav en indkøbsliste', 'Praktisk', 0, 'normal', true],
    ['Ryd op på skrivebordet', 'Arbejde', -1, 'low', true],
  ];
  return examples.map(([title, category, offset, priority, done]) =>
    ({ id: taskId(), title, category, date: dateKey(offset), priority, done }));
}

function loadTasks() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(stored)) return stored;
  } catch {
    // The planner remains usable in this tab if browser storage is unavailable.
  }
  const examples = initialTasks();
  try { localStorage.setItem(storageKey, JSON.stringify(examples)); } catch {}
  return examples;
}
let tasks = loadTasks();

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(tasks));
  } catch {
    byId('storage-note').textContent = 'Browseren kunne ikke gemme dine opgaver. Ændringerne er tilgængelige i denne fane.';
  }
  render();
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function taskRow(task, today) {
  const row = element('li', task.done ? 'task completed' : 'task');
  const check = element('input');
  check.type = 'checkbox';
  check.checked = task.done;
  check.dataset.task = task.id;
  check.setAttribute('aria-label', 'Markér som færdig: ' + task.title);
  check.addEventListener('change', () => {
    task.done = check.checked;
    save();
    const replacement = Array.from(byId('tasks').querySelectorAll('input')).find(input => input.dataset.task === task.id);
    (replacement ?? document.querySelector('[data-filter][aria-pressed="true"]')).focus();
  });

  const edit = element('button', 'task-main');
  edit.type = 'button';
  edit.setAttribute('aria-label', 'Redigér ' + task.title);
  edit.addEventListener('click', () => openEditor(task));
  const meta = element('span', 'task-meta');
  meta.append(element('span', 'category', task.category));
  if (task.date) {
    const overdue = !task.done && task.date < today;
    const dateLabel = task.date === today ? 'I dag' : shortDate.format(parseDate(task.date));
    const time = element('time', overdue ? 'overdue' : '', overdue ? 'Overskredet · ' + dateLabel : dateLabel);
    time.dateTime = task.date;
    meta.append(element('span', '', '·'), time);
  }
  edit.append(element('span', 'task-title', task.title), meta);
  row.append(check, edit, element('span', 'priority ' + task.priority, priorityNames[task.priority]));
  return row;
}

function deadlineRow(task) {
  const date = parseDate(task.date);
  const item = element('li');
  const button = element('button', 'deadline');
  button.type = 'button';
  button.addEventListener('click', () => openEditor(task));
  const time = element('time', 'date-box', String(date.getDate()));
  time.dateTime = task.date;
  time.append(element('small', '', monthFormat.format(date).replace('.', '')));
  button.append(time, element('strong', '', task.title));
  item.append(button);
  return item;
}

function render() {
  const today = dateKey();
  const upcoming = tasks.filter(task => !task.done && task.date > today).sort((a, b) => a.date.localeCompare(b.date));
  const completed = tasks.filter(task => task.done).length;
  const percent = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
  byId('today-label').textContent = dateFormat.format(parseDate(today));
  byId('today-count').textContent = tasks.filter(task => !task.done && task.date === today).length;
  byId('upcoming-count').textContent = upcoming.length;
  byId('done-count').textContent = completed;
  byId('percent').textContent = percent + ' %';
  byId('ring').style.setProperty('--progress', percent + '%');
  byId('progress-caption').textContent = completed + ' af ' + tasks.length + ' færdige';
  byId('deadlines').replaceChildren(...upcoming.slice(0, 3).map(deadlineRow));
  byId('no-deadlines').hidden = upcoming.length > 0;

  const matchingDate = tasks.filter(task => {
    if (view === 'today') return task.date === today;
    if (view === 'upcoming') return task.date > today;
    return true;
  });
  const visible = matchingDate.filter(task => filter === 'all' || task.done === (filter === 'done'));
  visible.sort((a, b) => Number(a.done) - Number(b.done) || (a.date || '9999').localeCompare(b.date || '9999'));
  byId('breadcrumb').textContent = views[view];
  byId('list-title').textContent = { overview: 'Mine opgaver', today: 'Dagens opgaver', upcoming: 'Kommende opgaver', all: 'Alle opgaver' }[view];
  byId('list-subtitle').textContent = visible.length === 1 ? '1 opgave' : visible.length + ' opgaver';
  byId('tasks').replaceChildren(...visible.map(task => taskRow(task, today)));
  const empty = byId('empty');
  empty.hidden = visible.length !== 0;
  empty.textContent = filter === 'done' ? 'Ingen færdige opgaver her.' : 'Ingen opgaver i denne visning.';
  document.querySelectorAll('[data-view]').forEach(button => {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  document.querySelectorAll('[data-filter]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  });
}

function openEditor(task) {
  editingId = task?.id;
  form.reset();
  const fields = form.elements;
  fields.title.setCustomValidity('');
  fields.title.value = task?.title ?? '';
  fields.date.value = task?.date ?? (view === 'upcoming' ? dateKey(1) : dateKey());
  fields.priority.value = task?.priority ?? 'normal';
  fields.category.value = task?.category ?? 'Personligt';
  byId('editor-title').textContent = task ? 'Redigér opgave' : 'Ny opgave';
  byId('delete').hidden = !task;
  dialog.showModal();
  fields.title.focus();
}

function switchView(nextView, nextFilter = 'all') {
  view = nextView;
  filter = nextFilter;
  render();
}

document.querySelectorAll('[data-view]').forEach(button =>
  button.addEventListener('click', () => switchView(button.dataset.view)));
document.querySelectorAll('[data-go]').forEach(button =>
  button.addEventListener('click', () => {
    const target = button.dataset.go;
    if (target === 'done') switchView('all', 'done');
    else switchView(target, 'open');
  }));
document.querySelectorAll('[data-filter]').forEach(button =>
  button.addEventListener('click', () => switchView(view, button.dataset.filter)));
byId('new').addEventListener('click', () => openEditor());
byId('close').addEventListener('click', () => dialog.close());
form.elements.title.addEventListener('input', event => event.target.setCustomValidity(''));
form.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(form);
  const title = data.get('title').trim();
  if (!title) {
    form.elements.title.setCustomValidity('Skriv et navn til opgaven.');
    form.elements.title.reportValidity();
    return;
  }
  const changes = { title, date: data.get('date'), priority: data.get('priority'), category: data.get('category') };
  const existing = tasks.find(task => task.id === editingId);
  if (existing) Object.assign(existing, changes);
  else {
    tasks.push({ ...changes, id: taskId(), done: false });
    const today = dateKey();
    if ((view === 'today' && changes.date !== today) || (view === 'upcoming' && changes.date <= today)) view = 'all';
    if (filter === 'done') filter = 'open';
  }
  dialog.close();
  save();
});

byId('delete').addEventListener('click', () => {
  undoTask = tasks.find(task => task.id === editingId);
  if (!undoTask) return;
  tasks = tasks.filter(task => task.id !== editingId);
  dialog.close();
  save();
  byId('toast-text').textContent = 'Opgaven er slettet.';
  byId('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { byId('toast').hidden = true; undoTask = null; }, 12000);
});
byId('undo').addEventListener('click', () => {
  if (undoTask) tasks.push(undoTask);
  undoTask = null;
  byId('toast').hidden = true;
  clearTimeout(toastTimer);
  save();
  byId('new').focus();
});
render();
