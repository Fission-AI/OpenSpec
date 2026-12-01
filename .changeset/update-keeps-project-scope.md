---
"@fission-ai/openspec": patch
---

### Bug Fixes

- **`openspec update` no longer installs skills on your machine from a project that keeps its own.** Releases before 2.2 kept MiniMax Code's skills in `~/.minimax/skills`. Update took those for a global install, so running it in any project also installed every skill in `~/.agents/skills`. Update now refreshes the skills the folder you run it in uses. In a project with its own skills that is the project alone, and it says when the global skills are behind. In a project that uses the global skills, or outside any project, it refreshes the global ones as before.
