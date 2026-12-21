/* Daily Agenda — plugin para Obsidian
 * Transforma as notas diárias em uma agenda.
 *
 * Um compromisso é qualquer item de lista com horário no começo, numa nota diária:
 *   - [ ] 09:00 Reunião com a equipe
 *   - [x] 14:00-15:30 Dentista
 *   - 18h30 Academia
 * O resto da nota continua sendo uma nota normal.
 */
"use strict";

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
} = require("obsidian");

const VIEW_TYPE = "daily-agenda-view";

const DEFAULT_SETTINGS = {
  folder: "", // vazio = usar as configurações do plugin nativo "Notas diárias"
  format: "", // vazio = usar as configurações do plugin nativo "Notas diárias"
  heading: "Agenda",
  onlyUnderHeading: false,
  remindersEnabled: true,
  reminderMinutes: 10,
  upcomingDays: 7,
  showDone: true,
};

// Formato gravado:  "- [ ] 12:00 - 13:00 | Texto"  |  "- [ ] 12:00 | Texto"
// Também lê o antigo: "- [ ] 09:00-10:00 Texto"  |  "* 9h30 Texto"
const EVENT_RE =
  /^(\s*)([-*+])\s+(?:\[(.)\]\s+)?(\d{1,2})[:h](\d{2})(?:\s*[-–]\s*(\d{1,2})[:h](\d{2}))?(?:\s*\|\s*|\s+)(.+?)\s*$/;
// qualquer item de lista (usado para compromissos sem horário dentro da seção Agenda)
const ITEM_RE = /^(\s*)([-*+])\s+(?:\[(.)\]\s+)?(.*?)\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

const pad = (n) => String(n).padStart(2, "0");

/* ---- datas em português, independente do idioma do Obsidian ---- */
const PT_WD = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const PT_WD_LONG = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const PT_MON = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const PT_MON_LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/**
 * short "20 dez" · medium "20 dez 2026" · weekday "dom, 20 dez" ·
 * full "dom, 20 de dez de 2026" · long "domingo, 20 de dezembro" ·
 * monthYear "dezembro 2026" · numeric "20/12/2026" · dayName "domingo"
 */
function ptDate(input, style) {
  const d = moment.isMoment(input) ? input : moment(input, "YYYY-MM-DD");
  const D = d.date(), w = d.day(), m = d.month(), Y = d.year();
  switch (style) {
    case "short": return `${D} ${PT_MON[m]}`;
    case "medium": return `${D} ${PT_MON[m]} ${Y}`;
    case "weekday": return `${PT_WD[w]}, ${D} ${PT_MON[m]}`;
    case "full": return `${PT_WD[w]}, ${D} de ${PT_MON[m]} de ${Y}`;
    case "long": return `${PT_WD_LONG[w]}, ${D} de ${PT_MON_LONG[m]}`;
    case "monthYear": return `${PT_MON_LONG[m]} ${Y}`;
    case "dayName": return PT_WD_LONG[w];
    default: return `${pad(D)}/${pad(m + 1)}/${Y}`;
  }
}

/** Domingo da semana de `d` (semana começa no domingo, como no Brasil). */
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

/**
 * Compromissos de uma nota diária:
 *  - itens de lista que começam com horário (em qualquer lugar da nota, ou só na
 *    seção Agenda se `onlyUnderHeading`);
 *  - itens de lista SEM horário que estejam dentro da seção Agenda (compromissos
 *    do dia, sem hora marcada).
 */
function parseEvents(content, opts) {
  const lines = content.split("\n");
  const events = [];
  let inAgenda = false;
  let agendaLevel = 0;
  let inCode = false;
  let inFrontmatter = lines[0] === "---";
  const target = (opts.heading || "").trim().toLowerCase();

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
      const level = h[1].length;
      if (target && h[2].trim().toLowerCase() === target) {
        inAgenda = true;
        agendaLevel = level;
      } else if (inAgenda && level <= agendaLevel) {
        inAgenda = false;
      }
      continue;
    }

    const m = EVENT_RE.exec(line);
    if (m && (inAgenda || !opts.onlyUnderHeading)) {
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
          title: m[8],
          checkbox: m[3] !== undefined,
          done: m[3] !== undefined && m[3] !== " ",
          raw: line,
        });
        continue;
      }
    }

    // sem horário: só itens de primeiro nível dentro da seção Agenda
    if (!inAgenda) continue;
    const it = ITEM_RE.exec(line);
    if (!it || it[1].length || !it[4]) continue;
    events.push({
      line: i,
      start: null,
      end: null,
      allDay: true,
      title: it[4],
      checkbox: it[3] !== undefined,
      done: it[3] !== undefined && it[3] !== " ",
      raw: line,
    });
  }
  // sem horário primeiro (na ordem da nota), depois por horário
  events.sort((a, b) =>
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

    /** @type {Map<string, {date: string, file: TFile, events: any[]}>} */
    this.index = new Map();
    this.listeners = new Set();
    this.notified = new Set();
    this.notifyChange = debounce(() => this.listeners.forEach((fn) => fn()), 150, true);

    this.registerView(VIEW_TYPE, (leaf) => new AgendaView(leaf, this));

    this.addRibbonIcon("calendar-clock", "Abrir agenda", () => this.activateView());

    this.addCommand({
      id: "open-agenda",
      name: "Abrir agenda",
      callback: () => this.activateView(),
    });
    this.addCommand({
      id: "add-event",
      name: "Adicionar compromisso",
      callback: () => new EventModal(this.app, this, this.dateOfActiveNote() || today()).open(),
    });
    this.addCommand({
      id: "delete-event",
      name: "Excluir compromisso (ou toda a série) da linha atual",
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
      name: "Abrir nota de hoje",
      callback: () => this.openDailyNote(today()),
    });

    this.addSettingTab(new AgendaSettingTab(this.app, this));

    // ```agenda``` dentro de qualquer nota mostra os próximos compromissos.
    // Aceita "dias: 14" no corpo do bloco.
    this.registerMarkdownCodeBlockProcessor("agenda", (source, el, ctx) => {
      const m = /dias?\s*:\s*(\d+)/i.exec(source);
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
      await this.rebuildIndex();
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

  coreDailyOptions() {
    try {
      const p = this.app.internalPlugins?.getPluginById?.("daily-notes");
      return (p && p.enabled && p.instance && p.instance.options) || {};
    } catch (e) {
      return {};
    }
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
    this.index.clear();
    const files = this.app.vault.getMarkdownFiles();
    await Promise.all(files.map((f) => this.reindexFile(f, true)));
    this.notifyChange();
  }

  async reindexFile(file, silent) {
    const date = this.dateOfFile(file);
    if (!date) {
      if (this.index.delete(file.path) && !silent) this.notifyChange();
      return;
    }
    const content = await this.app.vault.cachedRead(file);
    const events = parseEvents(content, this.settings);
    this.index.set(file.path, { date, file, events });
    if (!silent) this.notifyChange();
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
      else if (!(existing instanceof TFolder)) throw new Error(`"${cur}" não é uma pasta`);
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
    const headingName = (this.settings.heading || "").trim();
    if (!start && !headingName) {
      throw new Error("compromissos sem horário precisam de um título de seção nas configurações");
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
        (e) => e.start === start && e.title.trim().toLowerCase() === want
      );
      if (dup) { added = false; return content; }

      const lines = content.length ? content.split("\n") : [];
      let hIdx = -1, hLevel = 0;
      if (headingName) {
        for (let i = 0; i < lines.length; i++) {
          const h = HEADING_RE.exec(lines[i]);
          if (h && h[2].trim().toLowerCase() === headingName.toLowerCase()) {
            hIdx = i; hLevel = h[1].length; break;
          }
        }
      }

      if (headingName && hIdx === -1) {
        // não existe a seção: cria no fim
        while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
        if (lines.length) lines.push("");
        lines.push(`## ${headingName}`, text, "");
        return lines.join("\n");
      }

      // limites da seção (ou da nota inteira, se não houver título configurado)
      const from = hIdx + 1;
      let to = lines.length;
      for (let i = from; i < lines.length; i++) {
        const h = HEADING_RE.exec(lines[i]);
        if (h && hIdx !== -1 && h[1].length <= hLevel) { to = i; break; }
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
      new Notice(added
        ? `Compromisso adicionado em ${ptDate(date)}`
        : `Já existe esse compromisso em ${ptDate(date)}`);
    }
    return added;
  }

  /** Adiciona o mesmo compromisso em várias datas, criando as notas que faltarem. */
  async addRecurring(dates, start, end, title) {
    const progress = new Notice(`Criando ${dates.length} compromissos…`, 0);
    let added = 0, skipped = 0, created = 0;
    try {
      for (const date of dates) {
        if (!this.fileForDate(date)) created++;
        if (await this.addEvent(date, start, end, title, { silent: true })) added++;
        else skipped++;
      }
    } finally {
      progress.hide();
    }
    const parts = [`${added} compromisso(s) adicionado(s)`];
    if (created) parts.push(`${created} nota(s) criada(s)`);
    if (skipped) parts.push(`${skipped} já existia(m)`);
    new Notice(parts.join(" · "), 8000);
  }

  async toggleEvent(file, ev) {
    await this.app.vault.process(file, (content) => {
      const lines = content.split("\n");
      const line = lines[ev.line];
      if (line !== ev.raw) {
        new Notice("A nota mudou; tente de novo.");
        return content;
      }
      if (ev.checkbox) {
        lines[ev.line] = line.replace(/\[(.)\]/, ev.done ? "[ ]" : "[x]");
      } else {
        lines[ev.line] = line.replace(/^(\s*[-*+]\s+)/, "$1[x] ");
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
    const parts = [`${removed} compromisso(s) excluído(s)`];
    if (trashed) parts.push(`${trashed} nota(s) vazia(s) na lixeira`);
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
        const when = diff < 1 ? "agora" : `em ${Math.round(diff)} min`;
        const msg = `${ev.start} — ${ev.title} (${when})`;
        new Notice(`⏰ ${msg}`, 15000);
        try {
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            const n = new Notification("Agenda", { body: msg });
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

/** Predicado: é "o mesmo" compromisso? (mesmo título e mesmo início) */
function sameEventAs(ev) {
  const title = ev.title.trim().toLowerCase();
  return (e) => e.start === ev.start && e.title.trim().toLowerCase() === title;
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
  const events = (entry ? entry.events : []).filter((e) => plugin.settings.showDone || !e.done);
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

    row.createSpan({
      cls: "da-time",
      text: ev.allDay ? "Dia todo" : ev.end ? `${ev.start}–${ev.end}` : ev.start,
    });
    row.createSpan({ cls: "da-title", text: ev.title });
    const del = row.createSpan({ cls: "da-del clickable-icon" });
    setIcon(del, "trash-2");
    del.setAttr("aria-label", "Excluir…");
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      plugin.openDeleteModal(date, ev);
    });

    row.addEventListener("click", () => plugin.openDailyNote(date, ev.line));
    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const menu = new Menu();
      menu.addItem((i) => i.setTitle("Abrir na nota").setIcon("file-text").onClick(() => plugin.openDailyNote(date, ev.line)));
      menu.addItem((i) => i.setTitle(ev.done ? "Marcar como pendente" : "Marcar como concluído").setIcon("check")
        .onClick(() => plugin.toggleEvent(entry.file, ev)));
      menu.addSeparator();
      menu.addItem((i) => i.setTitle("Excluir…").setIcon("trash-2").onClick(() => plugin.openDeleteModal(date, ev)));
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
    const label = i === 0 ? "Hoje" : i === 1 ? "Amanhã" : ptDate(d, "dayName");
    const head = wrap.createDiv({ cls: "da-day-head" });
    head.createSpan({ cls: "da-day-name", text: label });
    head.createSpan({ cls: "da-day-date", text: ptDate(d, "short") });
    head.addEventListener("click", () => plugin.openDailyNote(key));
    renderEventList(wrap, plugin, key, entry, { emptyText: "Nada marcado" });
  }
  if (!any) wrap.createDiv({ cls: "da-empty", text: `Nenhum compromisso nos próximos ${days} dias.` });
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
    this.render = this.render.bind(this);
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return "Agenda"; }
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
    const root = this.contentEl;
    root.empty();
    root.addClass("da-view");
    const byDate = this.plugin.byDate();

    /* ---- cabeçalho do mês ---- */
    const nav = root.createDiv({ cls: "da-nav" });
    const prev = nav.createEl("button", { cls: "clickable-icon", text: "‹" });
    prev.setAttr("aria-label", "Mês anterior");
    nav.createDiv({ cls: "da-month", text: ptDate(this.month, "monthYear") });
    const next = nav.createEl("button", { cls: "clickable-icon", text: "›" });
    next.setAttr("aria-label", "Próximo mês");
    const todayBtn = nav.createEl("button", { cls: "da-today-btn", text: "Hoje" });
    prev.onclick = () => { this.month.subtract(1, "month"); this.render(); };
    next.onclick = () => { this.month.add(1, "month"); this.render(); };
    todayBtn.onclick = () => {
      this.month = moment().startOf("month");
      this.selected = today();
      this.render();
    };

    /* ---- grade do mês ---- */
    const grid = root.createDiv({ cls: "da-grid" });
    for (const w of PT_WD) grid.createDiv({ cls: "da-wd", text: w });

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
        if (total) cell.setAttr("aria-label", `${total} compromisso(s)`);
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
    head.createDiv({ cls: "da-section-title", text: ptDate(sel, "long") });
    const actions = head.createDiv({ cls: "da-actions" });
    const openBtn = actions.createEl("button", { text: "Nota" });
    openBtn.setAttr("aria-label", "Abrir (ou criar) a nota do dia");
    openBtn.onclick = () => this.plugin.openDailyNote(this.selected);
    const addBtn = actions.createEl("button", { cls: "mod-cta", text: "+ Compromisso" });
    addBtn.onclick = () => new EventModal(this.app, this.plugin, this.selected).open();
    renderEventList(dayBox, this.plugin, this.selected, byDate.get(this.selected), {
      emptyText: "Nenhum compromisso neste dia.",
    });

    /* ---- próximos dias ---- */
    const up = root.createDiv({ cls: "da-section" });
    up.createDiv({ cls: "da-section-title", text: `Próximos ${this.plugin.settings.upcomingDays} dias` });
    renderUpcoming(up, this.plugin, this.plugin.settings.upcomingDays, { showEmptyDays: false });
  }
}

/* ------------------------------------------------------------------ */
/* Modal de novo compromisso                                           */
/* ------------------------------------------------------------------ */

/** Botão que mostra a data em português e abre o seletor nativo ao clicar. */
function datePickerButton(parent, value, onChange, style = "full") {
  const wrap = parent.createDiv({ cls: "da-date-pick" });
  const btn = wrap.createEl("button", { cls: "da-chip" });
  const icon = btn.createSpan({ cls: "da-chip-icon" });
  setIcon(icon, "calendar");
  const label = btn.createSpan();
  const input = wrap.createEl("input", { type: "date", cls: "da-date-native" });
  input.tabIndex = -1;
  const show = (v) => label.setText(/^\d{4}-\d{2}-\d{2}$/.test(v) ? ptDate(v, style) : "escolher data");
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
  constructor(app, plugin, date) {
    super(app);
    this.plugin = plugin;
    this.date = date;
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
    this.titleEl.setText("Novo compromisso");

    /* ---- o quê ---- */
    const titleInput = contentEl.createEl("input", {
      type: "text",
      cls: "da-em-title",
      attr: { placeholder: "O que vai acontecer?", "aria-label": "Título" },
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
    const dayBody = row("calendar", "Dia");
    const picker = datePickerButton(dayBody, this.date, (v) => {
      this.date = v;
      this.renderRecurrence();
    });
    const quick = dayBody.createDiv({ cls: "da-em-quick" });
    [["Hoje", 0], ["Amanhã", 1]].forEach(([txt, add]) => {
      const q = quick.createEl("button", { cls: "da-link-btn", text: txt });
      q.onclick = (e) => {
        e.preventDefault();
        this.date = moment().add(add, "days").format("YYYY-MM-DD");
        picker.set(this.date);
        this.renderRecurrence();
      };
    });

    /* ---- horário ---- */
    this.timeBody = row("clock", "Horário");
    this.renderTimes();

    /* ---- repetir ---- */
    const repBody = row("repeat", "Repetir");
    const sel = repBody.createEl("select", { cls: "dropdown" });
    [
      ["none", "Não se repete"],
      ["daily", "Todo dia"],
      ["weekdays", "Dias úteis (seg a sex)"],
      ["weekly", "Toda semana"],
      ["monthly", "Todo mês"],
    ].forEach(([v, t]) => sel.createEl("option", { value: v, text: t }));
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
    const cancel = btns.createEl("button", { text: "Cancelar" });
    cancel.onclick = () => this.close();
    this.submitBtn = btns.createEl("button", { cls: "mod-cta", text: "Adicionar" });
    this.submitBtn.onclick = () => this.submit();

    this.renderRecurrence();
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
      field("start", "Início");
      el.createSpan({ cls: "da-em-dash", text: "até" });
      field("end", "Fim (opcional)");
    }
    const chip = el.createEl("button", {
      cls: "da-chip da-chip-toggle" + (this.timed ? "" : " is-active"),
      text: "Dia todo",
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
      l.createSpan({ text: "A cada" });
      const units = { daily: ["dia", "dias"], weekly: ["semana", "semanas"], monthly: ["mês", "meses"] }[r.type];
      let unitEl;
      num(l, r.interval, (v) => {
        r.interval = Math.max(1, v);
        unitEl.setText(r.interval === 1 ? units[0] : units[1]);
        this.updateSummary();
      });
      unitEl = l.createSpan({ text: r.interval === 1 ? units[0] : units[1] });
    }

    /* dias da semana */
    if (r.type === "weekly") {
      const l = line();
      l.createSpan({ text: "Nos dias" });
      const box = l.createDiv({ cls: "da-weekdays" });
      PT_WD.forEach((label, day) => {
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
    l.createSpan({ text: "Termina" });
    const endSel = l.createEl("select", { cls: "dropdown" });
    endSel.createEl("option", { value: "count", text: "depois de" });
    endSel.createEl("option", { value: "until", text: "em" });
    endSel.value = r.endType;
    endSel.addEventListener("change", () => {
      r.endType = endSel.value;
      this.renderRecurrence();
    });
    if (r.endType === "count") {
      let unitEl;
      num(l, r.count, (v) => {
        r.count = v;
        unitEl.setText(v === 1 ? "vez" : "vezes");
        this.updateSummary();
      }, MAX_OCCURRENCES);
      unitEl = l.createSpan({ text: r.count === 1 ? "vez" : "vezes" });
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
    const btnText = n > 1 ? `Adicionar ${n}` : "Adicionar";
    this.submitBtn && this.submitBtn.setText(btnText);

    if (this.rule.type !== "none" && !n) {
      el.createDiv({ cls: "da-em-warn", text: "Nenhuma data: confira o início e o fim." });
      return;
    }
    if (n > 1) {
      el.createDiv({ cls: "da-em-sum-main", text: `${n} compromissos` });
      el.createDiv({ text: `${ptDate(dates[0], "weekday")} → ${ptDate(dates[n - 1], dates[0].slice(0, 4) === dates[n - 1].slice(0, 4) ? "weekday" : "medium")}` });
    }
    if (missing) {
      el.createDiv({ text: missing === 1 ? "Cria 1 nota diária" : `Cria ${missing} notas diárias` });
    }
    if (n >= MAX_OCCURRENCES) el.createDiv({ cls: "da-em-warn", text: `Limite de ${MAX_OCCURRENCES} datas` });
  }

  async submit() {
    if (this.busy) return;
    if (!this.title.trim()) { new Notice("Escreva o que é o compromisso."); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) { new Notice("Data inválida."); return; }
    let start = null, end = null;
    if (this.timed) {
      start = parseTime(this.start);
      end = parseTime(this.end);
      if (!start) { new Notice("Horário de início inválido (use 24h, ex.: 14:30)."); return; }
      if (end === null) { new Notice("Horário de fim inválido (use 24h, ex.: 15:00)."); return; }
      if (end && end <= start) { new Notice("O fim precisa ser depois do início."); return; }
    }
    const dates = this.dates();
    if (!dates.length) { new Notice("A recorrência não gera nenhuma data."); return; }
    this.busy = true;
    try {
      if (this.rule.type === "none") await this.plugin.addEvent(this.date, start, end, this.title);
      else await this.plugin.addRecurring(dates, start, end, this.title);
      this.close();
    } catch (e) {
      console.error(e);
      new Notice(`Não foi possível adicionar: ${e.message}`);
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
    this.titleEl.setText("Excluir compromisso");
    contentEl.addClass("da-modal");

    const when = ev.allDay ? "sem horário" : ev.end ? `${ev.start}–${ev.end}` : ev.start;
    contentEl.createEl("p", { cls: "da-del-what" }).append(
      createEl("strong", { text: ev.title }),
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
      const first = ptDate(this.series[0].date, "medium");
      const last = ptDate(this.series[n - 1].date, "medium");
      contentEl.createEl("p", {
        cls: "setting-item-description",
        text: `Aparece em ${n} dias, de ${first} a ${last} (mesmo título e mesmo horário).`,
      });
      new Setting(contentEl).setName("O que excluir").addDropdown((dd) =>
        dd
          .addOptions({
            all: `Todas as ocorrências (${n})`,
            future: `Desta data em diante (${nFuture})`,
            one: `Só a de ${ptDate(this.date, "short")}`,
          })
          .setValue(this.scope)
          .onChange((v) => {
            this.scope = v;
            this.updateButton();
          })
      );
    }

    new Setting(contentEl)
      .setName("Mandar notas que ficarem vazias para a lixeira")
      .setDesc("Notas diárias que só tinham este compromisso (além de títulos e do template).")
      .addToggle((t) => t.setValue(this.trashEmpty).onChange((v) => (this.trashEmpty = v)));

    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancelar").onClick(() => this.close()))
      .addButton((b) => {
        this.btn = b;
        b.setWarning().onClick(() => this.confirm());
      });
    this.updateButton();
  }

  updateButton() {
    const k = this.occurrences().length;
    this.btn.setButtonText(k === 1 ? "Excluir" : `Excluir ${k} ocorrências`);
  }

  async confirm() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.plugin.deleteOccurrences(this.occurrences(), this.ev, { trashEmpty: this.trashEmpty });
      this.close();
    } catch (e) {
      console.error(e);
      new Notice(`Não foi possível excluir: ${e.message}`);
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

    new Setting(containerEl).setName("Notas diárias").setHeading();

    new Setting(containerEl)
      .setName("Pasta")
      .setDesc(`Vazio = usa a do plugin "Notas diárias" (atual: "${core.folder || "/"}").`)
      .addText((t) => t.setPlaceholder(core.folder || "").setValue(s.folder).onChange((v) => { s.folder = v.trim(); save(); }));

    new Setting(containerEl)
      .setName("Formato do nome")
      .setDesc(`Formato moment.js. Vazio = usa o do plugin "Notas diárias" (atual: ${core.format || "YYYY-MM-DD"}).`)
      .addText((t) => t.setPlaceholder(core.format || "YYYY-MM-DD").setValue(s.format).onChange((v) => { s.format = v.trim(); save(); }));

    new Setting(containerEl).setName("Compromissos").setHeading();

    new Setting(containerEl)
      .setName("Título da seção")
      .setDesc("Novos compromissos são inseridos sob este título (criado se não existir).")
      .addText((t) => t.setValue(s.heading).onChange((v) => { s.heading = v; save(); }));

    new Setting(containerEl)
      .setName("Ler só dentro da seção")
      .setDesc("Se ligado, só itens com horário sob o título acima contam como compromissos. Se desligado, qualquer item com horário na nota diária conta.")
      .addToggle((t) => t.setValue(s.onlyUnderHeading).onChange((v) => { s.onlyUnderHeading = v; save(); }));

    new Setting(containerEl)
      .setName("Mostrar concluídos")
      .addToggle((t) => t.setValue(s.showDone).onChange((v) => { s.showDone = v; save(); }));

    new Setting(containerEl)
      .setName("Dias em \"Próximos\"")
      .addSlider((sl) => sl.setLimits(1, 31, 1).setValue(s.upcomingDays).setDynamicTooltip().onChange((v) => { s.upcomingDays = v; save(); }));

    new Setting(containerEl).setName("Lembretes").setHeading();

    new Setting(containerEl)
      .setName("Ativar lembretes")
      .setDesc("Mostra um aviso (e uma notificação do sistema, se permitido) antes de cada compromisso de hoje.")
      .addToggle((t) => t.setValue(s.remindersEnabled).onChange((v) => { s.remindersEnabled = v; save(); }));

    new Setting(containerEl)
      .setName("Antecedência (minutos)")
      .addText((t) => {
        t.inputEl.type = "number";
        t.setValue(String(s.reminderMinutes)).onChange((v) => { s.reminderMinutes = Math.max(0, parseInt(v) || 0); save(); });
      });
  }
}

module.exports = DailyAgendaPlugin;
module.exports.parseEvents = parseEvents; // usado nos testes
