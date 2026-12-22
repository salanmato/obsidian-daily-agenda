/* Daily Agenda — turns your daily notes into an agenda.
 *
 * An event is a list item in a daily note:
 *   - [ ] 12:00 - 13:00 | Lunch with Ana     (start - end | title)
 *   - [ ] 09:00 | Standup                    (start | title)
 *   - [ ] Pay the electricity bill           (all day, under the "Agenda" heading)
 * Everything else in the note stays a normal note.
 */
"use strict";

const obsidian = require("obsidian");
const {
  Plugin,
  ItemView,
  Modal,
  Notice,
  PluginSettingTab,
  Setting,
  MarkdownView,
  MarkdownRenderChild,
  TFile,
  TFolder,
  normalizePath,
  moment,
  debounce,
  Menu,
  setIcon,
} = obsidian;

const VIEW_TYPE = "daily-agenda-view";

const DEFAULT_SETTINGS = {
  language: "auto", // "auto" | "en" | "pt"
  folder: "", // vazio = usar as configurações do plugin nativo "Notas diárias"
  format: "", // vazio = usar as configurações do plugin nativo "Notas diárias"
  heading: "Agenda",
  otherHeadings: "Day planner", // outros títulos lidos como agenda (separados por vírgula)
  taskHeading: "", // vazio = "Tasks" / "Tarefas", conforme o idioma
  otherTaskHeadings: "Tasks, To do, Tarefas, A fazer",
  notesSection: true, // notas criadas pelo plugin ganham uma seção "Notas" para escrever
  onlyUnderHeading: false,
  remindersEnabled: true,
  reminderMinutes: 10,
  upcomingDays: 7,
  showDone: true,
};

// Formato gravado:  "- [ ] 12:00 - 13:00 | Texto"  |  "- [ ] 12:00 | Texto"
// Também lê: "09:00-10:00 Texto" | "9h30 Texto" | "17:00 - 22:00 - Texto" | "20:00 - 22:00: Texto"
const EVENT_RE =
  /^(\s*)([-*+])\s+(?:\[(.)\]\s+)?(\d{1,2})[:h](\d{2})(?:\s*[-–]\s*(\d{1,2})[:h](\d{2}))?(?:\s*\|\s*|\s*[-–—:]\s+|\s+)(.+?)\s*$/;
// qualquer item de lista (usado para compromissos sem horário dentro da seção Agenda)
const ITEM_RE = /^(\s*)([-*+])\s+(?:\[(.)\]\s+)?(.*?)\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

const pad = (n) => String(n).padStart(2, "0");

/* ------------------------------------------------------------------ */
/* Textos da interface: inglês é o padrão; português quando o          */
/* Obsidian estiver em português (ou quando escolhido nas opções).     */
/* ------------------------------------------------------------------ */

const STRINGS = {
  en: {
    // comandos e ribbon
    "cmd.open": "Open agenda",
    "cmd.add": "Add event",
    "cmd.delete": "Delete event on current line",
    "cmd.today": "Open today's note",
    "view.title": "Agenda",

    // painel
    "nav.prev": "Previous month",
    "nav.next": "Next month",
    "nav.today": "Today",
    "day.note": "Note",
    "day.noteTip": "Open (or create) this day's note",
    "day.add": "+ Event",
    "day.empty": "No events on this day.",
    "up.title": "Next {n} days",
    "up.today": "Today",
    "up.tomorrow": "Tomorrow",
    "up.nothing": "Nothing scheduled",
    "up.none": "No events in the next {n} days.",
    "cell.count_one": "{n} event",
    "cell.count_other": "{n} events",
    "ev.allDay": "All day",
    "ev.delete": "Delete…",
    "ev.openInNote": "Open in note",
    "ev.markDone": "Mark as done",
    "ev.markTodo": "Mark as not done",

    // avisos
    "n.added": "Event added on {date}",
    "n.exists": "This event already exists on {date}",
    "n.creating": "Creating {n} events…",
    "n.addedMany_one": "{n} event added",
    "n.addedMany_other": "{n} events added",
    "n.notesCreated_one": "{n} note created",
    "n.notesCreated_other": "{n} notes created",
    "n.skipped": "{n} already existed",
    "n.changed": "The note changed; try again.",
    "n.deleted_one": "{n} event deleted",
    "n.deleted_other": "{n} events deleted",
    "n.trashed_one": "{n} empty note moved to trash",
    "n.trashed_other": "{n} empty notes moved to trash",
    "n.reminderNow": "now",
    "n.reminderIn": "in {n} min",
    "err.notFolder": "\"{path}\" is not a folder",
    "err.noHeading": "events without a time need a section heading in the settings",
    "err.add": "Could not add: {msg}",
    "err.delete": "Could not delete: {msg}",

    // janela de novo compromisso
    "m.title": "New event",
    "m.what": "What's happening?",
    "m.whatLabel": "Title",
    "m.day": "Day",
    "m.time": "Time",
    "m.repeat": "Repeat",
    "m.pickDate": "pick a date",
    "m.start": "Start",
    "m.end": "End (optional)",
    "m.until": "to",
    "m.allDay": "All day",
    "r.none": "Does not repeat",
    "r.daily": "Every day",
    "r.weekdays": "Weekdays (Mon to Fri)",
    "r.weekly": "Every week",
    "r.monthly": "Every month",
    "r.every": "Every",
    "r.day_one": "day",
    "r.day_other": "days",
    "r.week_one": "week",
    "r.week_other": "weeks",
    "r.month_one": "month",
    "r.month_other": "months",
    "r.on": "On",
    "r.ends": "Ends",
    "r.after": "after",
    "r.onDate": "on",
    "r.times_one": "time",
    "r.times_other": "times",
    "s.count": "{n} events",
    "s.createsNotes_one": "Creates {n} daily note",
    "s.createsNotes_other": "Creates {n} daily notes",
    "s.noDates": "No dates: check the start and the end.",
    "s.limit": "Limit of {n} dates",
    "b.cancel": "Cancel",
    "b.add": "Add",
    "b.addN": "Add {n}",
    "v.title": "Write what the event is.",
    "v.date": "Invalid date.",
    "v.start": "Invalid start time (use 24h, e.g. 14:30).",
    "v.end": "Invalid end time (use 24h, e.g. 15:00).",
    "v.order": "The end must be after the start.",
    "v.noDates": "The recurrence produces no dates.",

    // janela de exclusão
    "d.title": "Delete event",
    "d.noTime": "no time",
    "d.appears": "Appears on {n} days, from {first} to {last} (same title and time).",
    "d.what": "What to delete",
    "d.all": "All occurrences ({n})",
    "d.future": "From this date on ({n})",
    "d.one": "Only the one on {date}",
    "d.trash": "Move notes that become empty to the trash",
    "d.trashDesc": "Daily notes that only had this event (besides headings and the template).",
    "d.btn": "Delete",
    "d.btnN": "Delete {n} occurrences",

    // configurações
    "set.language": "Language",
    "set.languageDesc": "Language of the interface. Command names change after restarting Obsidian.",
    "set.langAuto": "Automatic",
    "set.daily": "Daily notes",
    "set.folder": "Folder",
    "set.folderDesc": "Leave empty to use the Daily notes core plugin's folder (currently \"{v}\").",
    "set.format": "Date format",
    "set.formatDesc": "Moment.js format. Leave empty to use the Daily notes core plugin's format (currently {v}).",
    "set.events": "Events",
    "set.heading": "Section heading",
    "set.headingDesc": "New events are added under this heading (created if missing). Checkboxes without a time under it are all-day events; plain list items are just notes.",
    "set.only": "Read only inside the section",
    "set.onlyDesc": "When on, only timed items under the heading above count as events. When off, any checkbox with a time in a daily note counts.",
    "set.showDone": "Show completed events",
    "set.days": "Days in \"Next days\"",
    "set.reminders": "Reminders",
    "set.remindersOn": "Enable reminders",
    "set.remindersDesc": "Shows a notice (and a system notification, if allowed) before each of today's events.",
    "set.lead": "Minutes before",

    "notes.heading": "Notes",
    "set.notesSection": "Space for notes",
    "set.notesSectionDesc": "When an event creates a daily note, also add a \"Notes\" heading to write under.",

    // tarefas
    "cmd.addTask": "Add task",
    "kind.event": "Event",
    "kind.task": "Task",
    "task.heading": "Tasks",
    "task.title": "Tasks",
    "task.add": "+ Task",
    "task.empty": "No tasks on this day.",
    "ev.task": "Task",
    "cell.count.task_one": "{n} task",
    "cell.count.task_other": "{n} tasks",
    "n.added.task": "Task added on {date}",
    "n.exists.task": "This task already exists on {date}",
    "n.creating.task": "Creating {n} tasks…",
    "n.addedMany.task_one": "{n} task added",
    "n.addedMany.task_other": "{n} tasks added",
    "n.deleted.task_one": "{n} task deleted",
    "n.deleted.task_other": "{n} tasks deleted",
    "m.title.task": "New task",
    "m.what.task": "What needs to be done?",
    "s.count.task": "{n} tasks",
    "v.title.task": "Write what the task is.",
    "d.title.task": "Delete task",
    "set.otherHeadings": "Other agenda headings",
    "set.otherHeadingsDesc": "Also read as this section, separated by commas.",
    "set.taskHeading": "Tasks heading",
    "set.taskHeadingDesc": "New tasks are added under this heading (created if missing). Checkboxes without a time under it are tasks.",
    "set.otherTaskHeadings": "Other task headings",
  },

  pt: {
    "cmd.open": "Abrir agenda",
    "cmd.add": "Adicionar compromisso",
    "cmd.delete": "Excluir compromisso da linha atual",
    "cmd.today": "Abrir nota de hoje",
    "view.title": "Agenda",

    "nav.prev": "Mês anterior",
    "nav.next": "Próximo mês",
    "nav.today": "Hoje",
    "day.note": "Nota",
    "day.noteTip": "Abrir (ou criar) a nota do dia",
    "day.add": "+ Compromisso",
    "day.empty": "Nenhum compromisso neste dia.",
    "up.title": "Próximos {n} dias",
    "up.today": "Hoje",
    "up.tomorrow": "Amanhã",
    "up.nothing": "Nada marcado",
    "up.none": "Nenhum compromisso nos próximos {n} dias.",
    "cell.count_one": "{n} compromisso",
    "cell.count_other": "{n} compromissos",
    "ev.allDay": "Dia todo",
    "ev.delete": "Excluir…",
    "ev.openInNote": "Abrir na nota",
    "ev.markDone": "Marcar como concluído",
    "ev.markTodo": "Marcar como pendente",

    "n.added": "Compromisso adicionado em {date}",
    "n.exists": "Já existe esse compromisso em {date}",
    "n.creating": "Criando {n} compromissos…",
    "n.addedMany_one": "{n} compromisso adicionado",
    "n.addedMany_other": "{n} compromissos adicionados",
    "n.notesCreated_one": "{n} nota criada",
    "n.notesCreated_other": "{n} notas criadas",
    "n.skipped": "{n} já existia(m)",
    "n.changed": "A nota mudou; tente de novo.",
    "n.deleted_one": "{n} compromisso excluído",
    "n.deleted_other": "{n} compromissos excluídos",
    "n.trashed_one": "{n} nota vazia na lixeira",
    "n.trashed_other": "{n} notas vazias na lixeira",
    "n.reminderNow": "agora",
    "n.reminderIn": "em {n} min",
    "err.notFolder": "\"{path}\" não é uma pasta",
    "err.noHeading": "compromissos sem horário precisam de um título de seção nas configurações",
    "err.add": "Não foi possível adicionar: {msg}",
    "err.delete": "Não foi possível excluir: {msg}",

    "m.title": "Novo compromisso",
    "m.what": "O que vai acontecer?",
    "m.whatLabel": "Título",
    "m.day": "Dia",
    "m.time": "Horário",
    "m.repeat": "Repetir",
    "m.pickDate": "escolher data",
    "m.start": "Início",
    "m.end": "Fim (opcional)",
    "m.until": "até",
    "m.allDay": "Dia todo",
    "r.none": "Não se repete",
    "r.daily": "Todo dia",
    "r.weekdays": "Dias úteis (seg a sex)",
    "r.weekly": "Toda semana",
    "r.monthly": "Todo mês",
    "r.every": "A cada",
    "r.day_one": "dia",
    "r.day_other": "dias",
    "r.week_one": "semana",
    "r.week_other": "semanas",
    "r.month_one": "mês",
    "r.month_other": "meses",
    "r.on": "Nos dias",
    "r.ends": "Termina",
    "r.after": "depois de",
    "r.onDate": "em",
    "r.times_one": "vez",
    "r.times_other": "vezes",
    "s.count": "{n} compromissos",
    "s.createsNotes_one": "Cria {n} nota diária",
    "s.createsNotes_other": "Cria {n} notas diárias",
    "s.noDates": "Nenhuma data: confira o início e o fim.",
    "s.limit": "Limite de {n} datas",
    "b.cancel": "Cancelar",
    "b.add": "Adicionar",
    "b.addN": "Adicionar {n}",
    "v.title": "Escreva o que é o compromisso.",
    "v.date": "Data inválida.",
    "v.start": "Horário de início inválido (use 24h, ex.: 14:30).",
    "v.end": "Horário de fim inválido (use 24h, ex.: 15:00).",
    "v.order": "O fim precisa ser depois do início.",
    "v.noDates": "A recorrência não gera nenhuma data.",

    "d.title": "Excluir compromisso",
    "d.noTime": "sem horário",
    "d.appears": "Aparece em {n} dias, de {first} a {last} (mesmo título e mesmo horário).",
    "d.what": "O que excluir",
    "d.all": "Todas as ocorrências ({n})",
    "d.future": "Desta data em diante ({n})",
    "d.one": "Só a de {date}",
    "d.trash": "Mandar notas que ficarem vazias para a lixeira",
    "d.trashDesc": "Notas diárias que só tinham este compromisso (além de títulos e do template).",
    "d.btn": "Excluir",
    "d.btnN": "Excluir {n} ocorrências",

    "set.language": "Idioma",
    "set.languageDesc": "Idioma da interface. Os nomes dos comandos mudam depois de reiniciar o Obsidian.",
    "set.langAuto": "Automático",
    "set.daily": "Notas diárias",
    "set.folder": "Pasta",
    "set.folderDesc": "Vazio = usa a do plugin nativo \"Notas diárias\" (atual: \"{v}\").",
    "set.format": "Formato do nome",
    "set.formatDesc": "Formato moment.js. Vazio = usa o do plugin nativo \"Notas diárias\" (atual: {v}).",
    "set.events": "Compromissos",
    "set.heading": "Título da seção",
    "set.headingDesc": "Novos compromissos são inseridos sob este título (criado se não existir). Checkboxes sem horário sob ele são compromissos do dia todo; tópicos comuns são só anotações.",
    "set.only": "Ler só dentro da seção",
    "set.onlyDesc": "Se ligado, só itens com horário sob o título acima contam como compromissos. Se desligado, qualquer checkbox com horário na nota diária conta.",
    "set.showDone": "Mostrar concluídos",
    "set.days": "Dias em \"Próximos\"",
    "set.reminders": "Lembretes",
    "set.remindersOn": "Ativar lembretes",
    "set.remindersDesc": "Mostra um aviso (e uma notificação do sistema, se permitido) antes de cada compromisso de hoje.",
    "set.lead": "Antecedência (minutos)",

    "notes.heading": "Notas",
    "set.notesSection": "Espaço para anotações",
    "set.notesSectionDesc": "Quando um compromisso cria a nota do dia, inclui também o título \"Notas\" para você escrever embaixo.",

    // tarefas
    "cmd.addTask": "Adicionar tarefa",
    "kind.event": "Compromisso",
    "kind.task": "Tarefa",
    "task.heading": "Tarefas",
    "task.title": "Tarefas",
    "task.add": "+ Tarefa",
    "task.empty": "Nenhuma tarefa neste dia.",
    "ev.task": "Tarefa",
    "cell.count.task_one": "{n} tarefa",
    "cell.count.task_other": "{n} tarefas",
    "n.added.task": "Tarefa adicionada em {date}",
    "n.exists.task": "Já existe essa tarefa em {date}",
    "n.creating.task": "Criando {n} tarefas…",
    "n.addedMany.task_one": "{n} tarefa adicionada",
    "n.addedMany.task_other": "{n} tarefas adicionadas",
    "n.deleted.task_one": "{n} tarefa excluída",
    "n.deleted.task_other": "{n} tarefas excluídas",
    "m.title.task": "Nova tarefa",
    "m.what.task": "O que precisa ser feito?",
    "s.count.task": "{n} tarefas",
    "v.title.task": "Escreva o que é a tarefa.",
    "d.title.task": "Excluir tarefa",
    "set.otherHeadings": "Outros títulos de agenda",
    "set.otherHeadingsDesc": "Também lidos como essa seção, separados por vírgula.",
    "set.taskHeading": "Título das tarefas",
    "set.taskHeadingDesc": "Novas tarefas são inseridas sob este título (criado se não existir). Checkboxes sem horário sob ele são tarefas.",
    "set.otherTaskHeadings": "Outros títulos de tarefas",
  },
};

const DATE_NAMES = {
  en: {
    wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    wdLong: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    mon: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    monLong: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  },
  pt: {
    wd: ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"],
    wdLong: ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"],
    mon: ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"],
    monLong: ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"],
  },
};

let LANG = "en";

/** "auto" segue o idioma do Obsidian; "en"/"pt" forçam. */
function setLanguage(choice, obsidianApi) {
  if (choice === "en" || choice === "pt") { LANG = choice; return; }
  let lang = "en";
  try {
    if (obsidianApi && typeof obsidianApi.getLanguage === "function") lang = obsidianApi.getLanguage();
    else lang = window.localStorage.getItem("language") || "en";
  } catch (e) { /* fica em inglês */ }
  LANG = String(lang).toLowerCase().startsWith("pt") ? "pt" : "en";
}

/** Texto traduzido, com {variáveis}. */
function t(key, vars) {
  let s = STRINGS[LANG][key];
  if (s === undefined) s = STRINGS.en[key];
  if (s === undefined) s = key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ""));
  return s;
}

/** Chave do texto conforme o tipo: "n.added" ou "n.added.task". */
const forKind = (key, kind) => (kind === "task" ? `${key}.task` : key);

/** Texto no singular/plural conforme n. */
function tn(key, n, vars) {
  return t(`${key}_${n === 1 ? "one" : "other"}`, Object.assign({ n }, vars));
}

/**
 * Datas no idioma da interface.
 * short · medium · weekday · full · long · monthYear · dayName
 */
function fmtDate(input, style) {
  const d = moment.isMoment(input) ? input : moment(input, "YYYY-MM-DD");
  const D = d.date(), w = d.day(), m = d.month(), Y = d.year();
  const N = DATE_NAMES[LANG];
  if (LANG === "pt") {
    switch (style) {
      case "short": return `${D} ${N.mon[m]}`;
      case "weekday": return `${N.wd[w]}, ${D} ${N.mon[m]}`;
      case "full": return `${N.wd[w]}, ${D} de ${N.mon[m]} de ${Y}`;
      case "long": return `${N.wdLong[w]}, ${D} de ${N.monLong[m]}`;
      case "monthYear": return `${N.monLong[m]} ${Y}`;
      case "dayName": return N.wdLong[w];
      default: return `${D} ${N.mon[m]} ${Y}`; // medium
    }
  }
  switch (style) {
    case "short": return `${N.mon[m]} ${D}`;
    case "weekday": return `${N.wd[w]}, ${N.mon[m]} ${D}`;
    case "full": return `${N.wd[w]}, ${N.mon[m]} ${D}, ${Y}`;
    case "long": return `${N.wdLong[w]}, ${N.monLong[m]} ${D}`;
    case "monthYear": return `${N.monLong[m]} ${Y}`;
    case "dayName": return N.wdLong[w];
    default: return `${N.mon[m]} ${D}, ${Y}`; // medium
  }
}

/** Domingo da semana de `d` (a semana começa no domingo). */
const sundayOf = (d) => d.clone().subtract(d.day(), "days").startOf("day");

/**
 * Normaliza um horário digitado para HH:mm (24h).
 * Aceita "9", "09", "930", "0930", "9:30", "9h30", "9h", "21.30".
 * Retorna null se for inválido e "" se estiver vazio.
 */
function parseTime(input) {
  const s = String(input || "").trim().toLowerCase();
  if (!s) return "";
  let m = /^(\d{1,2})(?:[:h.](\d{2})?)?$/.exec(s) || /^(\d{1,2})(\d{2})$/.exec(s);
  if (!m) return null;
  const h = +m[1], min = m[2] ? +m[2] : 0;
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

const normHeading = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

/** Títulos de seção de cada tipo; o primeiro é o usado ao criar uma seção nova. */
function sectionNames(opts, kind) {
  const [main, others] = kind === "task"
    ? [(opts.taskHeading || "").trim() || t("task.heading"), opts.otherTaskHeadings]
    : [opts.heading, opts.otherHeadings];
  return [main, ...String(others || "").split(",")].map((n) => String(n || "").trim()).filter(Boolean);
}

/** O título é um destes nomes? Aceita complemento: "Day planner — 2026-11-13". */
function headingMatches(text, names) {
  const h = normHeading(text);
  return names.some((name) => {
    const n = normHeading(name);
    return h === n || (h.startsWith(n) && /^\s*[-–—:]/.test(h.slice(n.length)));
  });
}

/** Títulos da parte livre da nota: nada ali herda a seção da agenda. */
const NOTES_HEADINGS = ["Notes", "Notas"];

/**
 * Função que, a cada título lido, diz em que seção estamos: "event", "task" ou null.
 * Subtítulos herdam a seção do título acima deles, menos "Notas".
 */
function sectionTracker(opts) {
  const eventNames = sectionNames(opts, "event");
  const taskNames = sectionNames(opts, "task");
  const stack = [];
  return (level, text) => {
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack.length ? stack[stack.length - 1].kind : null;
    const kind = headingMatches(text, eventNames) ? "event" : headingMatches(text, taskNames) ? "task"
      : headingMatches(text, NOTES_HEADINGS) ? null : parent;
    stack.push({ level, kind });
    return kind;
  };
}

/**
 * Compromissos e tarefas de uma nota diária (`kind`: "event" ou "task"):
 *  - itens de lista que começam com horário (em qualquer lugar da nota, ou só na
 *    seção Agenda se `onlyUnderHeading`);
 *  - itens com checkbox e SEM horário dentro da seção Agenda (compromissos do dia,
 *    sem hora marcada) ou da seção Tarefas (tarefas).
 * O resto é anotação e não entra na agenda: tópicos comuns ("- texto") e, fora das
 * seções, tópicos com horário mas sem checkbox.
 */
function parseEvents(content, opts) {
  const lines = content.split("\n");
  const events = [];
  let section = null;
  const enter = sectionTracker(opts);
  let inCode = false;
  let inFrontmatter = lines[0] === "---";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (inFrontmatter) {
      if (i > 0 && /^(---|\.\.\.)\s*$/.test(line)) inFrontmatter = false;
      continue;
    }
    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const h = HEADING_RE.exec(line);
    if (h) {
      section = enter(h[1].length, h[2]);
      continue;
    }

    const m = EVENT_RE.exec(line);
    if (m && (section || (!opts.onlyUnderHeading && m[3] !== undefined))) {
      const sh = +m[4], sm = +m[5];
      if (sh <= 23 && sm <= 59) {
        let end = null;
        if (m[6] !== undefined) {
          const eh = +m[6], em = +m[7];
          if (eh <= 24 && em <= 59) end = `${pad(eh)}:${pad(em)}`;
        }
        events.push({
          line: i,
          start: `${pad(sh)}:${pad(sm)}`,
          end,
          allDay: false,
          kind: "event",
          title: m[8],
          checkbox: m[3] !== undefined,
          done: m[3] !== undefined && m[3] !== " ",
          raw: line,
        });
        continue;
      }
    }

    // sem horário: só itens de primeiro nível dentro da seção Agenda ou Tarefas
    if (!section) continue;
    const it = ITEM_RE.exec(line);
    if (!it || it[1].length || !it[4] || it[3] === undefined) continue; // sem checkbox = anotação
    events.push({
      line: i,
      start: null,
      end: null,
      allDay: true,
      kind: section,
      title: it[4],
      checkbox: true,
      done: it[3] !== " ",
      raw: line,
    });
  }
  // compromissos (sem horário primeiro, depois por horário) e, no fim, as tarefas na ordem da nota
  events.sort((a, b) =>
    (a.kind === b.kind ? 0 : a.kind === "task" ? 1 : -1) ||
    (a.allDay === b.allDay ? 0 : a.allDay ? -1 : 1) ||
    (a.start || "").localeCompare(b.start || "") ||
    a.line - b.line
  );
  return events;
}

/* ------------------------------------------------------------------ */
/* Plugin                                                              */
/* ------------------------------------------------------------------ */

class DailyAgendaPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    setLanguage(this.settings.language, obsidian);
    await this.loadCoreDailyConfig();

    /** @type {Map<string, {date: string, file: TFile, events: any[]}>} */
    this.index = new Map();
    this.listeners = new Set();
    this.notified = new Set();
    this.readSeq = new Map(); // caminho -> nº da leitura mais recente
    this.notifyChange = debounce(() => this.listeners.forEach((fn) => fn()), 150, true);

    this.registerView(VIEW_TYPE, (leaf) => new AgendaView(leaf, this));

    this.addRibbonIcon("calendar-clock", t("cmd.open"), () => this.activateView());

    this.addCommand({
      id: "open-agenda",
      name: t("cmd.open"),
      callback: () => this.activateView(),
    });
    this.addCommand({
      id: "add-event",
      name: t("cmd.add"),
      callback: () => new EventModal(this.app, this, this.dateOfActiveNote() || today()).open(),
    });
    this.addCommand({
      id: "add-task",
      name: t("cmd.addTask"),
      callback: () => new EventModal(this.app, this, this.dateOfActiveNote() || today(), "task").open(),
    });
    this.addCommand({
      id: "delete-event",
      name: t("cmd.delete"),
      editorCheckCallback: (checking, editor, ctx) => {
        const file = ctx.file;
        const date = file && this.dateOfFile(file);
        if (!date) return false;
        const line = editor.getCursor().line;
        const ev = parseEvents(editor.getValue(), this.settings).find((e) => e.line === line);
        if (!ev) return false;
        if (!checking) this.openDeleteModal(date, ev);
        return true;
      },
    });
    this.addCommand({
      id: "open-today",
      name: t("cmd.today"),
      callback: () => this.openDailyNote(today()),
    });

    this.addSettingTab(new AgendaSettingTab(this.app, this));

    // ```agenda``` dentro de qualquer nota mostra os próximos compromissos.
    // Aceita "days: 14" (ou "dias: 14") no corpo do bloco.
    this.registerMarkdownCodeBlockProcessor("agenda", (source, el, ctx) => {
      const m = /(?:days?|dias?)\s*:\s*(\d+)/i.exec(source);
      const days = m ? +m[1] : this.settings.upcomingDays;
      const render = () => {
        el.empty();
        renderUpcoming(el, this, days, { showEmptyDays: false });
      };
      render();
      this.listeners.add(render);
      const child = new MarkdownRenderChild(el);
      child.onunload = () => this.listeners.delete(render);
      ctx.addChild(child);
    });

    this.app.workspace.onLayoutReady(async () => {
      const onChange = (file) => {
        if (file instanceof TFile) this.reindexFile(file);
      };
      this.registerEvent(this.app.vault.on("modify", onChange));
      this.registerEvent(this.app.vault.on("create", onChange));
      this.registerEvent(
        this.app.vault.on("delete", (file) => {
          if (this.index.delete(file.path)) this.notifyChange();
        })
      );
      this.registerEvent(
        this.app.vault.on("rename", (file, oldPath) => {
          this.index.delete(oldPath);
          onChange(file);
          this.notifyChange();
        })
      );
      // enquanto se digita: atualiza a agenda sem esperar a nota ser salva
      this.registerEvent(
        this.app.workspace.on("editor-change", (editor, info) => {
          if (info && info.file) this.indexContent(info.file, editor.getValue());
        })
      );
      // pasta/formato das notas diárias trocados nas opções do Obsidian
      this.registerDomEvent(window, "focus", () => this.refreshCoreConfig());
      this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refreshCoreConfig()));
      // os eventos são registrados antes da leitura, para não perder mudanças feitas durante ela
      await this.rebuildIndex();
      this.checkReminders();
    });

    this.registerInterval(window.setInterval(() => this.checkReminders(), 30 * 1000));
    // virada do dia / avanço do relógio: atualiza a visão a cada minuto
    this.registerInterval(window.setInterval(() => this.notifyChange(), 60 * 1000));

    if (this.settings.remindersEnabled && typeof Notification !== "undefined" && Notification.permission === "default") {
      try { Notification.requestPermission(); } catch (e) { /* ignorado */ }
    }
  }

  onunload() {
    this.listeners.clear();
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
    await this.rebuildIndex();
  }

  /* --------- configuração das notas diárias --------- */

  /** Lê as opções do plugin nativo "Daily notes" (pasta, formato, template) do arquivo de configuração. */
  async loadCoreDailyConfig() {
    this.coreDaily = {};
    try {
      const path = normalizePath(`${this.app.vault.configDir}/daily-notes.json`);
      if (await this.app.vault.adapter.exists(path)) {
        this.coreDaily = JSON.parse(await this.app.vault.adapter.read(path)) || {};
      }
    } catch (e) {
      this.coreDaily = {};
    }
  }

  /** Relê as opções das notas diárias e, se mudaram, refaz o índice. */
  async refreshCoreConfig() {
    const before = JSON.stringify(this.coreDaily);
    await this.loadCoreDailyConfig();
    if (JSON.stringify(this.coreDaily) !== before) await this.rebuildIndex();
  }

  coreDailyOptions() {
    return this.coreDaily || {};
  }

  get dailyFolder() {
    const f = this.settings.folder || this.coreDailyOptions().folder || "";
    return normalizePath(f).replace(/^\/+|\/+$/g, "").replace(/^\.$/, "");
  }

  get dailyFormat() {
    return this.settings.format || this.coreDailyOptions().format || "YYYY-MM-DD";
  }

  get dailyTemplate() {
    return this.coreDailyOptions().template || "";
  }

  /** Data (YYYY-MM-DD) de um arquivo, se ele for uma nota diária. */
  dateOfFile(file) {
    if (!(file instanceof TFile) || file.extension !== "md") return null;
    const folder = this.dailyFolder;
    let rel = file.path.slice(0, -3); // tira ".md"
    if (folder) {
      if (!rel.startsWith(folder + "/")) return null;
      rel = rel.slice(folder.length + 1);
    }
    const fmt = this.dailyFormat;
    let d = moment(rel, fmt, true);
    if (!d.isValid() && !fmt.includes("/")) d = moment(file.basename, fmt, true);
    return d.isValid() ? d.format("YYYY-MM-DD") : null;
  }

  pathForDate(date) {
    const name = moment(date, "YYYY-MM-DD").format(this.dailyFormat);
    const folder = this.dailyFolder;
    return normalizePath(folder ? `${folder}/${name}.md` : `${name}.md`);
  }

  fileForDate(date) {
    const f = this.app.vault.getAbstractFileByPath(this.pathForDate(date));
    return f instanceof TFile ? f : null;
  }

  dateOfActiveNote() {
    const f = this.app.workspace.getActiveFile();
    return f ? this.dateOfFile(f) : null;
  }

  /* --------- índice --------- */

  async rebuildIndex() {
    const files = this.app.vault.getMarkdownFiles();
    const paths = new Set(files.map((f) => f.path));
    for (const path of [...this.index.keys()]) if (!paths.has(path)) this.index.delete(path);
    await Promise.all(files.map((f) => this.reindexFile(f)));
    this.notifyChange();
  }

  async reindexFile(file) {
    if (!this.dateOfFile(file)) {
      if (this.index.delete(file.path)) this.notifyChange();
      return;
    }
    // se outra leitura da mesma nota começar depois, só a mais nova vale
    const seq = (this.readSeq.get(file.path) || 0) + 1;
    this.readSeq.set(file.path, seq);
    const content = await this.app.vault.cachedRead(file);
    if (this.readSeq.get(file.path) !== seq) return;
    if (this.app.vault.getAbstractFileByPath(file.path) !== file) return; // apagada ou renomeada
    this.setEntry(file, content);
  }

  /** Indexa um conteúdo já em mãos (o texto do editor), descartando leituras em andamento. */
  indexContent(file, content) {
    if (!this.dateOfFile(file)) return;
    this.readSeq.set(file.path, (this.readSeq.get(file.path) || 0) + 1);
    this.setEntry(file, content);
  }

  setEntry(file, content) {
    const date = this.dateOfFile(file);
    if (!date) return;
    this.index.set(file.path, { date, file, events: parseEvents(content, this.settings) });
    this.notifyChange();
  }

  /** Map<YYYY-MM-DD, {file, events}> */
  byDate() {
    const out = new Map();
    for (const entry of this.index.values()) out.set(entry.date, entry);
    return out;
  }

  eventsOn(date) {
    for (const e of this.index.values()) if (e.date === date) return e;
    return null;
  }

  /* --------- ações --------- */

  async activateView() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = ws.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    ws.revealLeaf(leaf);
  }

  async ensureFolder(path) {
    const dir = path.split("/").slice(0, -1).join("/");
    if (!dir) return;
    const parts = dir.split("/");
    let cur = "";
    for (const p of parts) {
      cur = cur ? `${cur}/${p}` : p;
      const existing = this.app.vault.getAbstractFileByPath(cur);
      if (!existing) await this.app.vault.createFolder(cur);
      else if (!(existing instanceof TFolder)) throw new Error(t("err.notFolder", { path: cur }));
    }
  }

  async templateContent(date) {
    const tpl = this.dailyTemplate;
    if (!tpl) return "";
    const path = normalizePath(tpl.endsWith(".md") ? tpl : `${tpl}.md`);
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) return "";
    const d = moment(date, "YYYY-MM-DD");
    const now = moment();
    let text = await this.app.vault.read(f);
    text = text
      .replace(/{{\s*date\s*:\s*(.*?)\s*}}/gi, (_, fmt) => d.format(fmt))
      .replace(/{{\s*time\s*:\s*(.*?)\s*}}/gi, (_, fmt) => now.format(fmt))
      .replace(/{{\s*date\s*}}/gi, d.format(this.dailyFormat))
      .replace(/{{\s*time\s*}}/gi, now.format("HH:mm"))
      .replace(/{{\s*title\s*}}/gi, d.format(this.dailyFormat));
    return text;
  }

  async getOrCreateDailyNote(date) {
    let file = this.fileForDate(date);
    if (file) return file;
    const path = this.pathForDate(date);
    await this.ensureFolder(path);
    file = await this.app.vault.create(path, await this.templateContent(date));
    return file;
  }

  async openDailyNote(date, line) {
    const file = await this.getOrCreateDailyNote(date);
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file, line !== undefined ? { eState: { line } } : undefined);
    if (line !== undefined && leaf.view instanceof MarkdownView) {
      const editor = leaf.view.editor;
      editor.setCursor({ line, ch: editor.getLine(line).length });
      editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
    }
  }

  /**
   * Insere um compromisso na nota do dia, sob o título configurado.
   * `start` vazio/null = compromisso sem horário (vai antes dos que têm horário).
   */
  async addEvent(date, start, end, title, opts = {}) {
    start = start || null;
    end = start ? end || null : null;
    const kind = opts.kind === "task" ? "task" : "event";
    const names = sectionNames(this.settings, kind);
    const headingName = names[0] || "";
    if (!start && !headingName) {
      throw new Error(t("err.noHeading"));
    }
    const file = await this.getOrCreateDailyNote(date);
    let added = true;
    const text = start
      ? `- [ ] ${start}${end ? ` - ${end}` : ""} | ${title.trim()}`
      : `- [ ] ${title.trim()}`;

    await this.app.vault.process(file, (content) => {
      // já existe um compromisso igual (mesmo horário, ou ambos sem horário, e mesmo título)? não duplica
      const want = title.trim().toLowerCase();
      const dup = parseEvents(content, this.settings).some(
        (e) => e.kind === kind && e.start === start && e.title.trim().toLowerCase() === want
      );
      if (dup) { added = false; return content; }

      const lines = content.length ? content.split("\n") : [];
      // a seção com o título principal; se não houver, uma com título alternativo (ex.: "Day planner")
      let hIdx = -1;
      for (const group of [[headingName], names]) {
        if (!headingName || hIdx !== -1) break;
        hIdx = lines.findIndex((l) => {
          const h = HEADING_RE.exec(l);
          return h && headingMatches(h[2], group);
        });
      }

      if (headingName && hIdx === -1) {
        // não existe a seção: cria antes de "Notas" ou, se não houver, no fim
        const notesAt = lines.findIndex((l) => {
          const h = HEADING_RE.exec(l);
          return h && headingMatches(h[2], NOTES_HEADINGS);
        });
        if (notesAt !== -1) {
          const gap = notesAt > 0 && lines[notesAt - 1].trim() ? [""] : [];
          lines.splice(notesAt, 0, ...gap, `## ${headingName}`, text, "");
          return lines.join("\n");
        }
        // nota em branco: deixa um lugar para escrever
        if (!content.trim() && this.settings.notesSection) {
          return `## ${headingName}\n${text}\n\n## ${t("notes.heading")}\n`;
        }
        while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
        if (lines.length) lines.push("");
        lines.push(`## ${headingName}`, text, "");
        return lines.join("\n");
      }

      // limites da seção, até o próximo título (ou da nota inteira, se não houver título configurado)
      const from = hIdx + 1;
      let to = lines.length;
      for (let i = from; i < lines.length; i++) {
        const h = HEADING_RE.exec(lines[i]);
        if (h && hIdx !== -1) { to = i; break; }
      }

      // ordem: itens sem horário (chave "") primeiro, depois por horário
      const newKey = start || "";
      let insertAt = -1, lastItem = -1;
      for (let i = from; i < to; i++) {
        const it = ITEM_RE.exec(lines[i]);
        if (!it || it[1].length) continue; // não é item, ou é sub-item
        if (hIdx === -1 && !EVENT_RE.test(lines[i])) continue; // sem seção: só olha itens com horário
        lastItem = i;
        const m = EVENT_RE.exec(lines[i]);
        const key = m ? `${pad(+m[4])}:${pad(+m[5])}` : "";
        if (insertAt === -1 && key > newKey) insertAt = i;
      }
      if (insertAt === -1) {
        if (lastItem !== -1) {
          insertAt = lastItem + 1;
          while (insertAt < to && /^\s+\S/.test(lines[insertAt])) insertAt++; // pula sub-itens
        } else if (hIdx === -1) {
          // sem título: vai pro fim da nota
          while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
          lines.push(text);
          return lines.join("\n") + "\n";
        } else {
          insertAt = from; // logo abaixo do título
        }
      }
      lines.splice(insertAt, 0, text);
      return lines.join("\n");
    });
    if (!opts.silent) {
      new Notice(t(forKind(added ? "n.added" : "n.exists", kind), { date: fmtDate(date, "medium") }));
    }
    return added;
  }

  /** Adiciona o mesmo compromisso em várias datas, criando as notas que faltarem. */
  async addRecurring(dates, start, end, title, kind = "event") {
    const progress = new Notice(t(forKind("n.creating", kind), { n: dates.length }), 0);
    let added = 0, skipped = 0, created = 0;
    try {
      for (const date of dates) {
        if (!this.fileForDate(date)) created++;
        if (await this.addEvent(date, start, end, title, { silent: true, kind })) added++;
        else skipped++;
      }
    } finally {
      progress.hide();
    }
    const parts = [tn(forKind("n.addedMany", kind), added)];
    if (created) parts.push(tn("n.notesCreated", created));
    if (skipped) parts.push(t("n.skipped", { n: skipped }));
    new Notice(parts.join(" · "), 8000);
  }

  async toggleEvent(file, ev) {
    await this.app.vault.process(file, (content) => {
      const lines = content.split("\n");
      let at = ev.line;
      if (lines[at] !== ev.raw) {
        // a linha mudou de lugar? só segue se houver uma única igual
        at = lines.indexOf(ev.raw);
        if (at === -1 || lines.indexOf(ev.raw, at + 1) !== -1) {
          new Notice(t("n.changed"));
          return content;
        }
      }
      const line = lines[at];
      if (ev.checkbox) {
        lines[at] = line.replace(/\[(.)\]/, ev.done ? "[ ]" : "[x]");
      } else {
        lines[at] = line.replace(/^(\s*[-*+]\s+)/, "$1[x] ");
      }
      return lines.join("\n");
    });
  }

  /* --------- séries (mesmo compromisso em vários dias) --------- */

  /**
   * Todas as ocorrências do "mesmo" compromisso: mesmo título (sem diferenciar
   * maiúsculas) e mesmo horário de início (ou ambos sem horário).
   * Retorna [{date, file, events}] ordenado por data.
   */
  findSeries(ev) {
    const same = sameEventAs(ev);
    const out = [];
    for (const entry of this.index.values()) {
      const events = entry.events.filter(same);
      if (events.length) out.push({ date: entry.date, file: entry.file, events });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  }

  /** Nota que só tem títulos, linhas em branco e o que veio do template? */
  async isEmptyNote(content, date) {
    const tpl = new Set(
      (await this.templateContent(date)).split("\n").map((l) => l.trim()).filter(Boolean)
    );
    let body = content;
    if (body.startsWith("---\n")) {
      const end = body.indexOf("\n---", 4);
      if (end !== -1) body = body.slice(end + 4);
    }
    return body
      .split("\n")
      .map((l) => l.trim())
      .every((l) => !l || HEADING_RE.test(l) || tpl.has(l));
  }

  /**
   * Remove as ocorrências (e seus sub-itens) das notas.
   * opts.trashEmpty: manda para a lixeira as notas que ficarem vazias.
   */
  async deleteOccurrences(occurrences, ev, opts = {}) {
    const same = sameEventAs(ev);
    let removed = 0, trashed = 0;
    for (const occ of occurrences) {
      const file = occ.file;
      if (!(this.app.vault.getAbstractFileByPath(file.path) instanceof TFile)) continue;
      let newContent = null;
      await this.app.vault.process(file, (content) => {
        const lines = content.split("\n");
        // re-lê a nota agora, para não apagar a linha errada se ela mudou
        const targets = new Set(parseEvents(content, this.settings).filter(same).map((e) => e.line));
        const out = [];
        for (let i = 0; i < lines.length; i++) {
          if (!targets.has(i)) { out.push(lines[i]); continue; }
          removed++;
          const indent = /^\s*/.exec(lines[i])[0].length;
          // pula os sub-itens/linhas indentadas que pertencem a este item
          while (i + 1 < lines.length && lines[i + 1].trim() &&
                 /^\s*/.exec(lines[i + 1])[0].length > indent) i++;
        }
        newContent = out.join("\n");
        return newContent;
      });
      if (opts.trashEmpty && newContent !== null && (await this.isEmptyNote(newContent, occ.date))) {
        if (this.app.fileManager.trashFile) await this.app.fileManager.trashFile(file);
        else await this.app.vault.trash(file, true);
        trashed++;
      }
    }
    const parts = [tn(forKind("n.deleted", ev.kind), removed)];
    if (trashed) parts.push(tn("n.trashed", trashed));
    new Notice(parts.join(" · "), 8000);
  }

  /** Abre a janela de exclusão para um compromisso de uma data. */
  openDeleteModal(date, ev) {
    new DeleteSeriesModal(this.app, this, date, ev).open();
  }

  /* --------- lembretes --------- */

  checkReminders() {
    if (!this.settings.remindersEnabled) return;
    const now = moment();
    const date = now.format("YYYY-MM-DD");
    const entry = this.eventsOn(date);
    if (!entry) return;
    const lead = Math.max(0, +this.settings.reminderMinutes || 0);
    for (const ev of entry.events) {
      if (ev.done || ev.allDay) continue;
      const start = moment(`${date} ${ev.start}`, "YYYY-MM-DD HH:mm");
      const diff = start.diff(now, "minutes", true);
      const key = `${date}|${ev.start}|${ev.title}`;
      if (diff <= lead && diff > -1 && !this.notified.has(key)) {
        this.notified.add(key);
        const when = diff < 1 ? t("n.reminderNow") : t("n.reminderIn", { n: Math.round(diff) });
        const msg = `${ev.start} — ${displayTitle(ev.title)} (${when})`;
        new Notice(`⏰ ${msg}`, 15000);
        try {
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            const n = new Notification(t("view.title"), { body: msg });
            n.onclick = () => this.openDailyNote(date, ev.line);
          }
        } catch (e) { /* ignorado */ }
      }
    }
  }
}

function today() {
  return moment().format("YYYY-MM-DD");
}

/**
 * Texto do compromisso para exibir: tira a sintaxe de links.
 *   [[Página]] → Página · [[Página|Apelido]] → Apelido · [[Página#Seção]] → Página › Seção
 *   [texto](url) → texto
 * A nota em si não muda.
 */
function displayTitle(s) {
  return String(s)
    .replace(/!?\[\[([^\]|#]*)(#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_, page, sec, alias) => {
      if (alias) return alias;
      const section = sec ? sec.slice(1).replace(/^\^/, "") : "";
      if (page && section) return `${page} › ${section}`;
      return page || section;
    })
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}

/** Predicado: é "o mesmo" compromisso? (mesmo título e mesmo início) */
function sameEventAs(ev) {
  const title = ev.title.trim().toLowerCase();
  return (e) => e.kind === ev.kind && e.start === ev.start && e.title.trim().toLowerCase() === title;
}

const MAX_OCCURRENCES = 366;

/**
 * Datas (YYYY-MM-DD) de uma recorrência, a partir de `startDate` (inclusive).
 * rule = {
 *   type: "none" | "daily" | "weekdays" | "weekly" | "monthly",
 *   interval: n,              // a cada n dias/semanas/meses
 *   weekdays: [0..6],         // semanal: dias da semana (0 = domingo)
 *   endType: "until" | "count",
 *   until: "YYYY-MM-DD", count: n
 * }
 */
function recurrenceDates(startDate, rule) {
  const start = moment(startDate, "YYYY-MM-DD", true);
  if (!start.isValid()) return [];
  if (!rule || rule.type === "none") return [start.format("YYYY-MM-DD")];

  const interval = Math.max(1, parseInt(rule.interval) || 1);
  const byCount = rule.endType === "count";
  const limit = byCount ? Math.min(Math.max(1, parseInt(rule.count) || 1), MAX_OCCURRENCES) : MAX_OCCURRENCES;
  const until = byCount ? null : moment(rule.until, "YYYY-MM-DD", true);
  if (!byCount && (!until || !until.isValid() || until.isBefore(start, "day"))) return [];

  const out = [];
  const push = (d) => {
    if (until && d.isAfter(until, "day")) return false;
    out.push(d.format("YYYY-MM-DD"));
    return out.length < limit;
  };

  if (rule.type === "monthly") {
    // mesmo dia do mês; em meses mais curtos cai no último dia (ex.: 31 → 30/28)
    for (let k = 0; ; k++) {
      if (!push(start.clone().add(k * interval, "months"))) break;
    }
    return out;
  }

  const weekStart = sundayOf(start);
  const days =
    rule.type === "weekdays" ? [1, 2, 3, 4, 5]
    : rule.type === "weekly" ? (rule.weekdays && rule.weekdays.length ? rule.weekdays : [start.day()])
    : null;

  // percorre dia a dia (com teto de segurança de ~10 anos)
  for (let d = start.clone(), i = 0; i < 3700; d.add(1, "day"), i++) {
    if (until && d.isAfter(until, "day")) break;
    let ok;
    if (rule.type === "daily") ok = d.diff(start, "days") % interval === 0;
    else if (rule.type === "weekdays") ok = days.includes(d.day());
    else ok = days.includes(d.day()) && Math.floor(d.diff(weekStart, "days") / 7) % interval === 0;
    if (ok && !push(d.clone())) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Renderização compartilhada                                          */
/* ------------------------------------------------------------------ */

function renderEventList(container, plugin, date, entry, opts = {}) {
  const list = container.createDiv({ cls: "da-events" });
  const events = (entry ? entry.events : []).filter(
    (e) => (plugin.settings.showDone || !e.done) && (!opts.kind || e.kind === opts.kind)
  );
  if (!events.length) {
    if (opts.emptyText) list.createDiv({ cls: "da-empty", text: opts.emptyText });
    return list;
  }
  const isToday = date === today();
  const nowStr = moment().format("HH:mm");
  let nextMarked = false;

  for (const ev of events) {
    const row = list.createDiv({ cls: "da-event" });
    if (ev.done) row.addClass("is-done");
    if (ev.allDay) row.addClass("is-allday");
    if (ev.kind === "task") row.addClass("is-task");
    if (isToday && !ev.allDay) {
      const endStr = ev.end || ev.start;
      if (endStr < nowStr && !(ev.start <= nowStr && ev.end && ev.end > nowStr)) row.addClass("is-past");
      else if (ev.start <= nowStr && ev.end && ev.end > nowStr) row.addClass("is-now");
      else if (!nextMarked && ev.start >= nowStr && !ev.done) { row.addClass("is-next"); nextMarked = true; }
    }

    const cb = row.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox da-check" });
    cb.checked = ev.done;
    cb.addEventListener("click", (e) => {
      e.stopPropagation();
      plugin.toggleEvent(entry.file, ev);
    });

    if (opts.kind !== "task") row.createSpan({
      cls: "da-time",
      text: ev.kind === "task" ? t("ev.task") : ev.allDay ? t("ev.allDay") : ev.end ? `${ev.start}–${ev.end}` : ev.start,
    });
    row.createSpan({ cls: "da-title", text: displayTitle(ev.title) });
    const del = row.createSpan({ cls: "da-del clickable-icon" });
    setIcon(del, "trash-2");
    del.setAttr("aria-label", t("ev.delete"));
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      plugin.openDeleteModal(date, ev);
    });

    row.addEventListener("click", () => plugin.openDailyNote(date, ev.line));
    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const menu = new Menu();
      menu.addItem((i) => i.setTitle(t("ev.openInNote")).setIcon("file-text").onClick(() => plugin.openDailyNote(date, ev.line)));
      menu.addItem((i) => i.setTitle(ev.done ? t("ev.markTodo") : t("ev.markDone")).setIcon("check")
        .onClick(() => plugin.toggleEvent(entry.file, ev)));
      menu.addSeparator();
      menu.addItem((i) => i.setTitle(t("ev.delete")).setIcon("trash-2").onClick(() => plugin.openDeleteModal(date, ev)));
      menu.showAtMouseEvent(e);
    });
  }
  return list;
}

function renderUpcoming(container, plugin, days, opts = {}) {
  const wrap = container.createDiv({ cls: "da-upcoming" });
  const byDate = plugin.byDate();
  let any = false;
  for (let i = 0; i < days; i++) {
    const d = moment().add(i, "days");
    const key = d.format("YYYY-MM-DD");
    const entry = byDate.get(key);
    const has = entry && entry.events.some((e) => plugin.settings.showDone || !e.done);
    if (!has && !opts.showEmptyDays) continue;
    any = true;
    const label = i === 0 ? t("up.today") : i === 1 ? t("up.tomorrow") : fmtDate(d, "dayName");
    const head = wrap.createDiv({ cls: "da-day-head" });
    head.createSpan({ cls: "da-day-name", text: label });
    head.createSpan({ cls: "da-day-date", text: fmtDate(d, "short") });
    head.addEventListener("click", () => plugin.openDailyNote(key));
    renderEventList(wrap, plugin, key, entry, { emptyText: t("up.nothing") });
  }
  if (!any) wrap.createDiv({ cls: "da-empty", text: t("up.none", { n: days }) });
  return wrap;
}

/* ------------------------------------------------------------------ */
/* Visão da agenda (barra lateral)                                     */
/* ------------------------------------------------------------------ */

class AgendaView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.month = moment().startOf("month");
    this.selected = today();
    this.lastToday = this.selected;
    this.render = this.render.bind(this);
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return t("view.title"); }
  getIcon() { return "calendar-clock"; }

  async onOpen() {
    this.plugin.listeners.add(this.render);
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        const d = file && this.plugin.dateOfFile(file);
        if (d && d !== this.selected) {
          this.selected = d;
          this.month = moment(d).startOf("month");
          this.render();
        }
      })
    );
    this.render();
  }

  async onClose() {
    this.plugin.listeners.delete(this.render);
  }

  render() {
    // virou o dia com "hoje" selecionado: acompanha
    const now = today();
    if (now !== this.lastToday) {
      if (this.selected === this.lastToday) {
        this.selected = now;
        this.month = moment().startOf("month");
      }
      this.lastToday = now;
    }
    const root = this.contentEl;
    root.empty();
    root.addClass("da-view");
    const byDate = this.plugin.byDate();

    /* ---- cabeçalho do mês ---- */
    const nav = root.createDiv({ cls: "da-nav" });
    const prev = nav.createEl("button", { cls: "clickable-icon", text: "‹" });
    prev.setAttr("aria-label", t("nav.prev"));
    nav.createDiv({ cls: "da-month", text: fmtDate(this.month, "monthYear") });
    const next = nav.createEl("button", { cls: "clickable-icon", text: "›" });
    next.setAttr("aria-label", t("nav.next"));
    const todayBtn = nav.createEl("button", { cls: "da-today-btn", text: t("nav.today") });
    prev.onclick = () => { this.month.subtract(1, "month"); this.render(); };
    next.onclick = () => { this.month.add(1, "month"); this.render(); };
    todayBtn.onclick = () => {
      this.month = moment().startOf("month");
      this.selected = today();
      this.render();
    };

    /* ---- grade do mês ---- */
    const grid = root.createDiv({ cls: "da-grid" });
    for (const w of DATE_NAMES[LANG].wd) grid.createDiv({ cls: "da-wd", text: w });

    const start = sundayOf(this.month);
    const lastDay = this.month.clone().endOf("month").startOf("day");
    const end = lastDay.clone().add(6 - lastDay.day(), "days");
    const todayKey = today();
    for (let d = start.clone(); d.isSameOrBefore(end, "day"); d.add(1, "day")) {
      const key = d.format("YYYY-MM-DD");
      const entry = byDate.get(key);
      const cell = grid.createDiv({ cls: "da-cell" });
      if (!d.isSame(this.month, "month")) cell.addClass("is-other");
      if (key === todayKey) cell.addClass("is-today");
      if (key === this.selected) cell.addClass("is-selected");
      if (entry) cell.addClass("has-note");
      cell.createDiv({ cls: "da-num", text: String(d.date()) });
      const dots = cell.createDiv({ cls: "da-dots" });
      if (entry) {
        const pending = entry.events.filter((e) => !e.done).length;
        const total = entry.events.length;
        for (let i = 0; i < Math.min(total, 3); i++) {
          dots.createSpan({ cls: i < pending ? "da-dot" : "da-dot is-done" });
        }
        const tasks = entry.events.filter((e) => e.kind === "task").length;
        const label = [];
        if (total - tasks) label.push(tn("cell.count", total - tasks));
        if (tasks) label.push(tn("cell.count.task", tasks));
        if (total) cell.setAttr("aria-label", label.join(" · "));
      }
      cell.addEventListener("click", () => {
        this.selected = key;
        if (key.slice(0, 7) !== this.month.format("YYYY-MM")) this.month = moment(key).startOf("month");
        this.render();
      });
      cell.addEventListener("dblclick", () => this.plugin.openDailyNote(key));
    }

    /* ---- dia selecionado ---- */
    const sel = moment(this.selected);
    const dayBox = root.createDiv({ cls: "da-section" });
    const head = dayBox.createDiv({ cls: "da-section-head" });
    head.createDiv({ cls: "da-section-title", text: fmtDate(sel, "long") });
    const actions = head.createDiv({ cls: "da-actions" });
    const openBtn = actions.createEl("button", { text: t("day.note") });
    openBtn.setAttr("aria-label", t("day.noteTip"));
    openBtn.onclick = () => this.plugin.openDailyNote(this.selected);
    const addBtn = actions.createEl("button", { cls: "mod-cta", text: t("day.add") });
    addBtn.onclick = () => new EventModal(this.app, this.plugin, this.selected).open();
    renderEventList(dayBox, this.plugin, this.selected, byDate.get(this.selected), {
      emptyText: t("day.empty"),
      kind: "event",
    });

    /* ---- tarefas do dia ---- */
    const taskBox = root.createDiv({ cls: "da-section" });
    const taskHead = taskBox.createDiv({ cls: "da-section-head" });
    const dayTasks = (byDate.get(this.selected) || { events: [] }).events.filter((e) => e.kind === "task");
    const doneCount = dayTasks.filter((e) => e.done).length;
    taskHead.createDiv({
      cls: "da-section-title",
      text: t("task.title") + (dayTasks.length ? ` (${doneCount}/${dayTasks.length})` : ""),
    });
    const addTask = taskHead.createDiv({ cls: "da-actions" }).createEl("button", { text: t("task.add") });
    addTask.onclick = () => new EventModal(this.app, this.plugin, this.selected, "task").open();
    renderEventList(taskBox, this.plugin, this.selected, byDate.get(this.selected), {
      emptyText: t("task.empty"),
      kind: "task",
    });

    /* ---- próximos dias ---- */
    const up = root.createDiv({ cls: "da-section" });
    up.createDiv({ cls: "da-section-title", text: t("up.title", { n: this.plugin.settings.upcomingDays }) });
    renderUpcoming(up, this.plugin, this.plugin.settings.upcomingDays, { showEmptyDays: false });
  }
}

/* ------------------------------------------------------------------ */
/* Modal de novo compromisso                                           */
/* ------------------------------------------------------------------ */

/** Botão que mostra a data no idioma da interface e abre o seletor nativo ao clicar. */
function datePickerButton(parent, value, onChange, style = "full") {
  const wrap = parent.createDiv({ cls: "da-date-pick" });
  const btn = wrap.createEl("button", { cls: "da-chip" });
  const icon = btn.createSpan({ cls: "da-chip-icon" });
  setIcon(icon, "calendar");
  const label = btn.createSpan();
  const input = wrap.createEl("input", { type: "date", cls: "da-date-native" });
  input.tabIndex = -1;
  const show = (v) => label.setText(/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v, style) : t("m.pickDate"));
  input.value = value;
  show(value);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    try { input.showPicker(); } catch (err) { input.focus(); input.click(); }
  });
  input.addEventListener("change", () => {
    if (!input.value) return;
    show(input.value);
    onChange(input.value);
  });
  return { set: (v) => { input.value = v; show(v); } };
}

class EventModal extends Modal {
  constructor(app, plugin, date, kind = "event") {
    super(app);
    this.plugin = plugin;
    this.date = date;
    this.kind = kind;
    const next = moment().add(1, "hour").startOf("hour");
    this.start = next.format("HH:mm");
    this.end = "";
    this.timed = true;
    this.title = "";
    this.rule = {
      type: "none",
      interval: 1,
      weekdays: null, // null = acompanha o dia da semana da data escolhida
      endType: "count",
      count: 10,
      until: moment(date).add(3, "months").format("YYYY-MM-DD"),
    };
  }

  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass("da-event-modal");

    /* ---- compromisso ou tarefa ---- */
    const kinds = contentEl.createDiv({ cls: "da-em-kinds" });
    const kindBtns = ["event", "task"].map((k) => {
      const b = kinds.createEl("button", { cls: "da-chip da-chip-toggle", text: t(`kind.${k}`) });
      b.onclick = (e) => { e.preventDefault(); this.kind = k; applyKind(); };
      return [k, b];
    });
    const applyKind = () => {
      this.titleEl.setText(t(forKind("m.title", this.kind)));
      titleInput.setAttr("placeholder", t(forKind("m.what", this.kind)));
      this.timeBody.parentElement.toggleClass("is-hidden", this.kind === "task");
      kindBtns.forEach(([k, b]) => b.toggleClass("is-active", k === this.kind));
      this.updateSummary();
    };

    /* ---- o quê ---- */
    const titleInput = contentEl.createEl("input", {
      type: "text",
      cls: "da-em-title",
      attr: { placeholder: t("m.what"), "aria-label": t("m.whatLabel") },
    });
    titleInput.addEventListener("input", () => (this.title = titleInput.value));
    titleInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); this.submit(); }
    });
    setTimeout(() => titleInput.focus(), 0);

    const rows = contentEl.createDiv({ cls: "da-em-rows" });
    const row = (icon, label) => {
      const r = rows.createDiv({ cls: "da-em-row" });
      const ic = r.createDiv({ cls: "da-em-icon", attr: { "aria-label": label } });
      setIcon(ic, icon);
      return r.createDiv({ cls: "da-em-body" });
    };

    /* ---- dia ---- */
    const dayBody = row("calendar", t("m.day"));
    const picker = datePickerButton(dayBody, this.date, (v) => {
      this.date = v;
      this.renderRecurrence();
    });
    const quick = dayBody.createDiv({ cls: "da-em-quick" });
    [[t("up.today"), 0], [t("up.tomorrow"), 1]].forEach(([txt, add]) => {
      const q = quick.createEl("button", { cls: "da-link-btn", text: txt });
      q.onclick = (e) => {
        e.preventDefault();
        this.date = moment().add(add, "days").format("YYYY-MM-DD");
        picker.set(this.date);
        this.renderRecurrence();
      };
    });

    /* ---- horário ---- */
    this.timeBody = row("clock", t("m.time"));
    this.renderTimes();

    /* ---- repetir ---- */
    const repBody = row("repeat", t("m.repeat"));
    const sel = repBody.createEl("select", { cls: "dropdown" });
    ["none", "daily", "weekdays", "weekly", "monthly"].forEach((v) =>
      sel.createEl("option", { value: v, text: t(`r.${v}`) })
    );
    sel.value = this.rule.type;
    sel.addEventListener("change", () => {
      this.rule.type = sel.value;
      this.renderRecurrence();
    });
    this.recEl = contentEl.createDiv({ cls: "da-em-rec" });

    /* ---- rodapé ---- */
    const footer = contentEl.createDiv({ cls: "da-em-footer" });
    this.summaryEl = footer.createDiv({ cls: "da-em-summary" });
    const btns = footer.createDiv({ cls: "da-em-buttons" });
    const cancel = btns.createEl("button", { text: t("b.cancel") });
    cancel.onclick = () => this.close();
    this.submitBtn = btns.createEl("button", { cls: "mod-cta", text: t("b.add") });
    this.submitBtn.onclick = () => this.submit();

    this.renderRecurrence();
    applyKind();
  }

  /** Horário em texto, sempre 24h (o seletor nativo pode mostrar AM/PM). */
  renderTimes() {
    const el = this.timeBody;
    el.empty();
    if (this.timed) {
      const field = (key, label) => {
        const i = el.createEl("input", {
          type: "text",
          cls: "da-time-input",
          attr: { placeholder: "--:--", inputmode: "numeric", "aria-label": label, maxlength: "5" },
        });
        i.value = this[key];
        i.addEventListener("input", () => (this[key] = i.value));
        i.addEventListener("blur", () => {
          const n = parseTime(i.value);
          if (n !== null) { i.value = n; this[key] = n; }
          i.toggleClass("da-invalid", n === null);
        });
        i.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); this.submit(); }
        });
        return i;
      };
      field("start", t("m.start"));
      el.createSpan({ cls: "da-em-dash", text: t("m.until") });
      field("end", t("m.end"));
    }
    const chip = el.createEl("button", {
      cls: "da-chip da-chip-toggle" + (this.timed ? "" : " is-active"),
      text: t("m.allDay"),
    });
    chip.onclick = (e) => {
      e.preventDefault();
      this.timed = !this.timed;
      this.renderTimes();
    };
  }

  currentWeekdays() {
    if (this.rule.weekdays) return this.rule.weekdays;
    const d = moment(this.date, "YYYY-MM-DD", true);
    return d.isValid() ? [d.day()] : [];
  }

  dates() {
    if (this.rule.type === "none") return /^\d{4}-\d{2}-\d{2}$/.test(this.date) ? [this.date] : [];
    return recurrenceDates(this.date, Object.assign({}, this.rule, { weekdays: this.currentWeekdays() }));
  }

  renderRecurrence() {
    const el = this.recEl;
    if (!el) return;
    el.empty();
    const r = this.rule;
    el.toggleClass("is-hidden", r.type === "none");
    if (r.type === "none") { this.updateSummary(); return; }

    const line = () => el.createDiv({ cls: "da-em-rec-line" });
    const num = (parent, value, onChange, max) => {
      const i = parent.createEl("input", { type: "number", cls: "da-num-input" });
      i.min = "1";
      if (max) i.max = String(max);
      i.value = String(value);
      i.addEventListener("input", () => onChange(parseInt(i.value) || 1));
      return i;
    };

    /* a cada N … */
    if (r.type !== "weekdays") {
      const l = line();
      l.createSpan({ text: t("r.every") });
      const unit = { daily: "r.day", weekly: "r.week", monthly: "r.month" }[r.type];
      let unitEl;
      num(l, r.interval, (v) => {
        r.interval = Math.max(1, v);
        unitEl.setText(tn(unit, r.interval));
        this.updateSummary();
      });
      unitEl = l.createSpan({ text: tn(unit, r.interval) });
    }

    /* dias da semana */
    if (r.type === "weekly") {
      const l = line();
      l.createSpan({ text: t("r.on") });
      const box = l.createDiv({ cls: "da-weekdays" });
      DATE_NAMES[LANG].wd.forEach((label, day) => {
        const btn = box.createEl("button", {
          cls: "da-wd-btn" + (this.currentWeekdays().includes(day) ? " is-active" : ""),
          text: label,
        });
        btn.onclick = (e) => {
          e.preventDefault();
          const set = new Set(this.currentWeekdays());
          if (set.has(day)) set.delete(day); else set.add(day);
          r.weekdays = [...set].sort();
          this.renderRecurrence();
        };
      });
    }

    /* término */
    const l = line();
    l.createSpan({ text: t("r.ends") });
    const endSel = l.createEl("select", { cls: "dropdown" });
    endSel.createEl("option", { value: "count", text: t("r.after") });
    endSel.createEl("option", { value: "until", text: t("r.onDate") });
    endSel.value = r.endType;
    endSel.addEventListener("change", () => {
      r.endType = endSel.value;
      this.renderRecurrence();
    });
    if (r.endType === "count") {
      let unitEl;
      num(l, r.count, (v) => {
        r.count = v;
        unitEl.setText(tn("r.times", v));
        this.updateSummary();
      }, MAX_OCCURRENCES);
      unitEl = l.createSpan({ text: tn("r.times", r.count) });
    } else {
      datePickerButton(l, r.until, (v) => {
        r.until = v;
        this.updateSummary();
      }, "medium");
    }

    this.updateSummary();
  }

  updateSummary() {
    if (!this.summaryEl) return;
    const el = this.summaryEl;
    el.empty();
    const dates = this.dates();
    const n = dates.length;
    const missing = dates.filter((d) => !this.plugin.fileForDate(d)).length;
    const btnText = n > 1 ? t("b.addN", { n }) : t("b.add");
    this.submitBtn && this.submitBtn.setText(btnText);

    if (this.rule.type !== "none" && !n) {
      el.createDiv({ cls: "da-em-warn", text: t("s.noDates") });
      return;
    }
    if (n > 1) {
      el.createDiv({ cls: "da-em-sum-main", text: t(forKind("s.count", this.kind), { n }) });
      el.createDiv({ text: `${fmtDate(dates[0], "weekday")} → ${fmtDate(dates[n - 1], dates[0].slice(0, 4) === dates[n - 1].slice(0, 4) ? "weekday" : "medium")}` });
    }
    if (missing) {
      el.createDiv({ text: tn("s.createsNotes", missing) });
    }
    if (n >= MAX_OCCURRENCES) el.createDiv({ cls: "da-em-warn", text: t("s.limit", { n: MAX_OCCURRENCES }) });
  }

  async submit() {
    if (this.busy) return;
    if (!this.title.trim()) { new Notice(t(forKind("v.title", this.kind))); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) { new Notice(t("v.date")); return; }
    let start = null, end = null;
    if (this.timed && this.kind === "event") {
      start = parseTime(this.start);
      end = parseTime(this.end);
      if (!start) { new Notice(t("v.start")); return; }
      if (end === null) { new Notice(t("v.end")); return; }
      if (end && end <= start) { new Notice(t("v.order")); return; }
    }
    const dates = this.dates();
    if (!dates.length) { new Notice(t("v.noDates")); return; }
    this.busy = true;
    try {
      if (this.rule.type === "none") await this.plugin.addEvent(this.date, start, end, this.title, { kind: this.kind });
      else await this.plugin.addRecurring(dates, start, end, this.title, this.kind);
      this.close();
    } catch (e) {
      console.error(e);
      new Notice(t("err.add", { msg: e.message }));
    } finally {
      this.busy = false;
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ------------------------------------------------------------------ */
/* Modal de exclusão                                                   */
/* ------------------------------------------------------------------ */

class DeleteSeriesModal extends Modal {
  constructor(app, plugin, date, ev) {
    super(app);
    this.plugin = plugin;
    this.date = date;
    this.ev = ev;
    this.series = plugin.findSeries(ev);
    this.scope = this.series.length > 1 ? "all" : "one";
    this.trashEmpty = true;
  }

  occurrences() {
    if (this.scope === "one") return this.series.filter((o) => o.date === this.date);
    if (this.scope === "future") return this.series.filter((o) => o.date >= this.date);
    return this.series;
  }

  onOpen() {
    const { contentEl } = this;
    const ev = this.ev;
    this.titleEl.setText(t(forKind("d.title", ev.kind)));
    contentEl.addClass("da-modal");

    const when = ev.kind === "task" ? t("ev.task") : ev.allDay ? t("d.noTime") : ev.end ? `${ev.start}–${ev.end}` : ev.start;
    contentEl.createEl("p", { cls: "da-del-what" }).append(
      createEl("strong", { text: displayTitle(ev.title) }),
      ` · ${when}`
    );

    const n = this.series.length;
    const count = (sc) => {
      this.scope = sc;
      return this.occurrences().length;
    };
    const nFuture = count("future");
    this.scope = n > 1 ? "all" : "one";

    if (n > 1) {
      const first = fmtDate(this.series[0].date, "medium");
      const last = fmtDate(this.series[n - 1].date, "medium");
      contentEl.createEl("p", {
        cls: "setting-item-description",
        text: t("d.appears", { n, first, last }),
      });
      new Setting(contentEl).setName(t("d.what")).addDropdown((dd) =>
        dd
          .addOptions({
            all: t("d.all", { n }),
            future: t("d.future", { n: nFuture }),
            one: t("d.one", { date: fmtDate(this.date, "short") }),
          })
          .setValue(this.scope)
          .onChange((v) => {
            this.scope = v;
            this.updateButton();
          })
      );
    }

    new Setting(contentEl)
      .setName(t("d.trash"))
      .setDesc(t("d.trashDesc"))
      .addToggle((t) => t.setValue(this.trashEmpty).onChange((v) => (this.trashEmpty = v)));

    new Setting(contentEl)
      .addButton((b) => b.setButtonText(t("b.cancel")).onClick(() => this.close()))
      .addButton((b) => {
        this.btn = b;
        b.setWarning().onClick(() => this.confirm());
      });
    this.updateButton();
  }

  updateButton() {
    const k = this.occurrences().length;
    this.btn.setButtonText(k === 1 ? t("d.btn") : t("d.btnN", { n: k }));
  }

  async confirm() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.plugin.deleteOccurrences(this.occurrences(), this.ev, { trashEmpty: this.trashEmpty });
      this.close();
    } catch (e) {
      console.error(e);
      new Notice(t("err.delete", { msg: e.message }));
    } finally {
      this.busy = false;
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

/* ------------------------------------------------------------------ */
/* Configurações                                                       */
/* ------------------------------------------------------------------ */

class AgendaSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;
    const core = this.plugin.coreDailyOptions();
    const save = () => this.plugin.saveSettings();

    new Setting(containerEl)
      .setName(t("set.language"))
      .setDesc(t("set.languageDesc"))
      .addDropdown((dd) =>
        dd
          .addOptions({ auto: t("set.langAuto"), en: "English", pt: "Português" })
          .setValue(s.language)
          .onChange(async (v) => {
            s.language = v;
            setLanguage(v, obsidian);
            await save();
            this.display();
          })
      );

    new Setting(containerEl).setName(t("set.daily")).setHeading();

    new Setting(containerEl)
      .setName(t("set.folder"))
      .setDesc(t("set.folderDesc", { v: core.folder || "/" }))
      .addText((tx) => tx.setPlaceholder(core.folder || "").setValue(s.folder).onChange((v) => { s.folder = v.trim(); save(); }));

    new Setting(containerEl)
      .setName(t("set.format"))
      .setDesc(t("set.formatDesc", { v: core.format || "YYYY-MM-DD" }))
      .addText((tx) => tx.setPlaceholder(core.format || "YYYY-MM-DD").setValue(s.format).onChange((v) => { s.format = v.trim(); save(); }));

    new Setting(containerEl).setName(t("set.events")).setHeading();

    new Setting(containerEl)
      .setName(t("set.heading"))
      .setDesc(t("set.headingDesc"))
      .addText((tx) => tx.setValue(s.heading).onChange((v) => { s.heading = v; save(); }));

    new Setting(containerEl)
      .setName(t("set.otherHeadings"))
      .setDesc(t("set.otherHeadingsDesc"))
      .addText((tx) => tx.setValue(s.otherHeadings).onChange((v) => { s.otherHeadings = v; save(); }));

    new Setting(containerEl)
      .setName(t("set.taskHeading"))
      .setDesc(t("set.taskHeadingDesc"))
      .addText((tx) => tx.setPlaceholder(t("task.heading")).setValue(s.taskHeading).onChange((v) => { s.taskHeading = v; save(); }));

    new Setting(containerEl)
      .setName(t("set.otherTaskHeadings"))
      .setDesc(t("set.otherHeadingsDesc"))
      .addText((tx) => tx.setValue(s.otherTaskHeadings).onChange((v) => { s.otherTaskHeadings = v; save(); }));

    new Setting(containerEl)
      .setName(t("set.notesSection"))
      .setDesc(t("set.notesSectionDesc"))
      .addToggle((tg) => tg.setValue(s.notesSection).onChange((v) => { s.notesSection = v; save(); }));

    new Setting(containerEl)
      .setName(t("set.only"))
      .setDesc(t("set.onlyDesc"))
      .addToggle((tg) => tg.setValue(s.onlyUnderHeading).onChange((v) => { s.onlyUnderHeading = v; save(); }));

    new Setting(containerEl)
      .setName(t("set.showDone"))
      .addToggle((tg) => tg.setValue(s.showDone).onChange((v) => { s.showDone = v; save(); }));

    new Setting(containerEl)
      .setName(t("set.days"))
      .addSlider((sl) => sl.setLimits(1, 31, 1).setValue(s.upcomingDays).setDynamicTooltip().onChange((v) => { s.upcomingDays = v; save(); }));

    new Setting(containerEl).setName(t("set.reminders")).setHeading();

    new Setting(containerEl)
      .setName(t("set.remindersOn"))
      .setDesc(t("set.remindersDesc"))
      .addToggle((tg) => tg.setValue(s.remindersEnabled).onChange((v) => {
        s.remindersEnabled = v;
        save();
        if (v && typeof Notification !== "undefined" && Notification.permission === "default") {
          try { Notification.requestPermission(); } catch (e) { /* ignorado */ }
        }
      }));

    new Setting(containerEl)
      .setName(t("set.lead"))
      .addText((tx) => {
        tx.inputEl.type = "number";
        tx.setValue(String(s.reminderMinutes)).onChange((v) => { s.reminderMinutes = Math.max(0, parseInt(v) || 0); save(); });
      });
  }
}

module.exports = DailyAgendaPlugin;
module.exports.parseEvents = parseEvents; // usado nos testes
module.exports.displayTitle = displayTitle;
module.exports.STRINGS = STRINGS;
