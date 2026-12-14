# TODO / Roadmap

Each item is built on its own `feature/*` branch and delivered via PR (never directly on `main`).

- [x] feature/project-scaffold   - Electron skeleton, secure preload bridge, TODO list
- [x] feature/ldap-connect-validate - Connection string parsing + connect/bind validation with classified errors
- [x] feature/logging            - Persistent log file, in-app log viewer, open/export/clear
- [x] feature/ldap-options       - TLS options, timeout, base DN search test, user auth test, saved profiles
- [x] feature/windows-build      - Windows portable .exe (electron-builder) + GitHub Actions build

## Ideas for later
- Certificate chain viewer, multiple saved profiles with encrypted passwords, paged search, export results to CSV
