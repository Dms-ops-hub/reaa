# REAA documentation

REAA is a chat assistant for Karnataka real estate law (K-RERA). People ask about the law, projects, complaints and court cases, or attach a PDF. The app looks up matching records and an AI model writes the answer with sources.

| Document | What is in it |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the app works, with diagrams |
| [BUGS.md](BUGS.md) | Things that behave wrongly, worst first |
| [ISSUES.md](ISSUES.md) | Data, reliability and operations risks |
| [CLEANUP.md](CLEANUP.md) | Dead code, duplicates and leftovers |
| [OPTIMIZATIONS.md](OPTIMIZATIONS.md) | Ways to make it faster and cheaper |

## Fix these first

1. [The "New Consultation" button at the top empties the whole page](BUGS.md#bug-1). A one-line fix.
2. [When the AI fails, a prewritten answer is shown as if it were real](BUGS.md#bug-2), including fixed project costs.
3. [When the search service fails, unrelated records are shown as sources](BUGS.md#bug-3).
4. [The app names the wrong complaint forms and the wrong interest rule](BUGS.md#bug-4).
5. [Half of the everyday legal questions never reach the law](BUGS.md#bug-5). "What happens in case the builder delays?" only searches court cases.
6. [A failed search is reported as "no documents" or "no complaints"](BUGS.md#bug-6).

## How this was written

- Based on branch `main` at commit `32d3157`. Line numbers refer to that commit.
- All code of the app was read, line by line. The presentations, the audit report and the version history page were not.
- The pages and parts of the server code were run on their own, with stand-ins for sign-in, databases and AI models. Bugs found that way are marked *tested*. The full app was not started, and the live site and databases were not touched.
- The form and rule numbers in bug 4 were compared with the text of the Karnataka rules on casemine.com, not with the printed gazette.
- No application code was changed.
