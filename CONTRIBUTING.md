# 🤝 Contributing to Antigravity Private Cockpit

Thank you for your interest in contributing to **Antigravity Private Cockpit**! We welcome bug reports, feature suggestions, code enhancements, and documentation improvements.

---

## 🛠️ Development Setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/DF-Guan/antigravity-cockpit.git
   cd antigravity-cockpit
   ```

2. **Install development toolchain**:
   ```bash
   npm install -g @vscode/vsce ovsx
   ```

3. **Validate code syntax & integrity**:
   ```bash
   node -e "const fs=require('fs'),p=require('path'),cp=require('child_process');const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):(e.name.endsWith('.js')?[p.join(d,e.name)]:[]));for(const f of walk('src')){cp.execFileSync(process.execPath,['-c',f],{stdio:'inherit'});}"
   npm test
   ```

---

## 🛡️ Core Contribution Guidelines

- **🔒 100% Offline & Zero Telemetry**:
  - The extension must NEVER make outbound telemetry requests to any third-party server.
  - All metrics must be computed strictly locally from the local Language Server and SQLite storage.
- **⚡ Performance First**:
  - Keep status bar updates sub-millisecond and non-blocking.
  - Webview dashboard must remain snappy with zero heavy client-side bundle bloat.
- **🌐 Bilingual Consistency**:
  - Any new UI text or tooltip must support both English and Chinese (`src/utils/i18n.js`).

---

## 🚀 Pull Request & Commit Conventions

1. Fork the repo and create your branch from `main`:
   ```bash
   git checkout -b feature/my-cool-feature
   ```
2. Keep commit messages concise using English Conventional Commits (`feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `<= 72` chars header):
   - For minor optimizations, write **only the key points** (a clear subject line plus 2–4 short bullets if needed—no verbose prose).
3. **Sync `README.md` & `README_zh.md` in the same change** whenever adding or modifying settings, commands, shortcuts, public API fields, or user-visible behavior.
4. Ensure all tests pass (`npm test`, including `FM-19` & `FM-34` README sync checks).
5. Submit a Pull Request targeting `main`.