# Security

## Reporting a vulnerability

Write to mellowcontactinc@gmail.com. Please do not open a public issue or pull request before a fix is released, because it would show the problem to people who could use it.

Say, if you can:

- what an attacker can do and what a person has to click first
- the version of Mellow and the system
- the steps or a small page that shows the problem

You will get an answer and, if you want, a mention in the release notes. Mellow is made by one person, so there is no guaranteed response time and no paid bounty.

## Supported versions

Only the newest release gets fixes. Mellow updates itself, so older versions should disappear quickly.

## What counts

The [threat model](docs/threat-model.md) says what Mellow protects, what it does not, and which test checks it. Particularly useful are ways to:

- reach files, programs or other sites' data from a page
- read data of another profile, or anything left after a private window
- show a false address in the bar
- install an update or an extension that was changed on the way
- use the camera, microphone, location, screen or home network without a question

Problems in Chromium or Electron themselves are best reported to [Chromium](https://www.chromium.org/Home/chromium-security/reporting-security-bugs/) or [Electron](https://github.com/electron/electron/security/policy). Known limits listed in the threat model, such as programs already running on the computer, are not treated as vulnerabilities.
