# StudySpace

Student workspace for course calendars, focus sessions, weekly goals, music, and reminders.

## Web app

The GitHub Pages site runs entirely in your browser. Your workspace is stored locally in that browser. Import .ics files or calendar URLs when the provider permits browser access. Use Settings to export or restore backups.

## Full local application

Download StudySpace.zip from the site, extract it, and run Start StudySpace.bat. Python 3.10+ is required. The local server adds reliable calendar URL fetching and Gmail SMTP reminders. Configure Gmail in Settings using a Google app password and keep the server running. Never commit credentials or workspace databases.

The source in this repository also runs locally with python server.py --open. The server uses server-index.html; index.html is the static Pages edition.

## Publish

GitHub Pages can serve the root of the default branch. The .nojekyll file keeps the static site unchanged.

## Tests

Run python -m unittest -v to test the local backend.
