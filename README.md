# Daily Agenda

Turn your daily notes into an agenda without them losing their role as notes. Your events stay as plain Markdown in each day's note. The plugin reads them and shows them as a calendar, a day list and upcoming events, and it can remind you before each one.

*[Leia em português](README.pt-BR.md)*

## Writing events

An event is a list item in a daily note:

```markdown
## Agenda
- [ ] Pay the electricity bill
- [ ] 09:00 | Standup
- [ ] 12:00 - 13:00 | Lunch with Ana
- [x] 18:00 | Gym
```

- **Timed events:** `start | title` or `start - end | title`, always in 24-hour time. By default, timed items count anywhere in the note.
- **All-day events:** any checkbox without a time under the `## Agenda` heading. The heading name is configurable.
- **Tasks:** any checkbox without a time under a `## Tasks` heading.
- **Your notes:** everything else stays a plain note. Bullets without a checkbox (`- text`) never become all-day events or tasks.
- **Other headings:** `Day planner` is also read as the agenda, and `To do`, `Tarefas` and `A fazer` as tasks. You can change these names in the settings.
- **Completed events:** check the box, either in the note or in the agenda.
- The plugin also reads the shorter form without the bar, such as `09:00-10:00 Title` or `9h30 Title`.

Everything else in the note stays a regular note. The plugin never touches it.

## Features

### Agenda panel

Open it from the ribbon icon or with the **Open agenda** command. It shows:

- a monthly calendar, with dots on days that have events;
- the selected day's events. Click one to jump to its line, or use the checkbox to mark it done;
- the next 7 days. The number of days is configurable;
- today's state at a glance: the event in progress is highlighted, the next one is marked, and past ones are dimmed.

Double-click a day to open its note, or to create it with your daily note template.

### Adding events

Use the **Add event** command or the **+ Event** button. Pick the day, time and title. The event is inserted under `## Agenda` in time order, and the day's note is created if needed.

### Recurring events

In the same window, choose **Repeat**:

- every day, weekdays, every week (on chosen weekdays) or every month;
- every *N* days, weeks or months;
- ending after *N* times or on a date.

The window shows how many dates will be created and how many daily notes will be added. Each occurrence is a normal line in its day's note, so you can edit or delete one without touching the others. Running the same series again skips the days that already have it.

### Deleting events and series

Use the trash icon in the panel, the right-click menu, or the **Delete event on current line** command. You can delete:

- all occurrences (same title and same start time);
- from this date on;
- only this one.

Daily notes left empty can be moved to the trash.

### Reminders

A notice, plus a system notification if allowed, a few minutes before each of today's events.

### Embedded agenda

Add this code block to any note, such as a home page, to show upcoming events:

````markdown
```agenda
days: 14
```
````

## Settings

| Setting | Default |
|---|---|
| Language | Automatic: follows Obsidian, English or Portuguese |
| Daily notes folder and date format | Taken from the core **Daily notes** plugin |
| Section heading | `Agenda` |
| Other agenda headings | `Day planner` |
| Tasks heading | `Tasks` or `Tarefas`, following the language |
| Other task headings | `Tasks, To do, Tarefas, A fazer` |
| Read only inside the section | Off |
| Show completed events | On |
| Days in "Next days" | 7 |
| Reminders / minutes before | On, 10 minutes |

## Languages

The interface is available in English and Portuguese. It follows Obsidian's language unless you choose one in the settings.

## Installation

- **From Obsidian:** go to *Settings → Community plugins → Browse*, search for **Daily Agenda** and install it.
- **Manually:** copy `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest) to `<vault>/.obsidian/plugins/daily-agenda/`. Then enable the plugin in *Community plugins*.

## License

[MIT](LICENSE)
