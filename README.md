# Donny

Donny is a personal AI assistant for macOS that helps students turn deadlines into study plans. Ask what to work on next, review a proposed task update, and approve it before Donny makes the change.

![Donny suggesting a study plan for a quiz, with related tasks and a pending update](design-studies/focus-workspace-impl/focus.png)

## From a study plan to a reminder

- **Plan your day.** Organize coursework by space, check due dates, and schedule native macOS reminders.
- **Review changes.** Revise a draft in conversation before approving it. Imported calendar events stay read-only.
- **Track AI spending.** Review token counts and estimated costs. Donny checks your configured budget before each billable request.

## Calendar

Select a day to see which tasks are due alongside your monthly schedule.

![October calendar with two tasks listed for the selected day](design-studies/focus-workspace-impl/calendar-selected.png)

## Mini window

Keep upcoming tasks visible while you study. Start a chat or add a task without opening the full workspace.

<p align="center">
  <img src="design-studies/core-mini-implementation/mini-expanded.png" width="420" alt="Donny Mini showing three upcoming tasks and shortcuts for chat and task creation">
</p>

## AI usage

Compare daily token usage with estimated costs and check how much of your monthly budget remains.

![AI usage dashboard with a daily chart, period summaries and monthly budget](design-studies/focus-workspace-impl/ai-usage-details.png)

*These screenshots show development previews with sample data.*

## Built with

Electron runs the desktop app. The React and TypeScript interface communicates with the main process through a preload bridge. The main process manages SQLite storage, task approvals, reminder scheduling, and AI requests.
