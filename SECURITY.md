# Security

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately:

1. Go to the [Security tab](https://github.com/KAE-Labs/jobtrail/security) of this repository.
2. Click **Report a vulnerability**.
3. Include the steps to reproduce it, the image tag or commit you're running, and what an
   attacker could do with it.

JobTrail is maintained by one person. I aim to reply within a week. Please give me a chance to
release a fix before you share the details publicly. I'll credit you in the advisory unless you'd
rather stay anonymous.

## Supported versions

Only the current `latest` images, built from `main`, get security fixes. Older `sha-<commit>`
tags are never updated. If you've pinned one, move to a newer tag to get a fix.

## JobTrail has no login

This is a known design limit. JobTrail is built for one person on a network they trust. Anyone who
can open the page can read, change and delete everything in it, and by default the web UI is
reachable by every device on your network.

- Run it only on a network you trust.
- Don't put it on the internet without a sign-in in front, such as Cloudflare Access or a VPN.
  The [README](README.md) covers the Cloudflare setup.

## What counts as a vulnerability

**In scope**, for example:

- Another website changing or reading your JobTrail data through your browser.
- A job listing, company profile or other imported content running code in the page.
- Getting the server to send requests to internal addresses, or to run commands or SQL.
- Passwords, connection strings or other secrets showing up in responses or logs.
- A vulnerable dependency, if you can show that JobTrail is actually affected.

**Not in scope:**

- The lack of a login, or anything that only requires being able to open the page.
- Problems in the job boards and other outside services JobTrail gets data from.
- Scanner output with no explanation of how it affects JobTrail.
