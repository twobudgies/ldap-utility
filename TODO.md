# TODO / Roadmap

Each item is built on its own `feature/*` branch and delivered via PR (never directly on `main`).

- [x] feature/project-scaffold   - Electron skeleton, secure preload bridge, TODO list
- [x] feature/ldap-connect-validate - Connection string parsing + connect/bind validation with classified errors
- [x] feature/logging            - Persistent log file, in-app log viewer, open/export/clear
- [x] feature/ldap-options       - TLS options, timeout, base DN search test, user auth test, saved profiles
- [x] feature/windows-build      - Windows portable .exe (electron-builder) + GitHub Actions build

- [x] fix/plain-ldap-tls         - plain ldap:// was wrongly forced into TLS
- [x] feature/attribute-report   - Users missing / having an attribute value, per group or whole directory, with CSV export

- [x] feature/cert-viewer        - Server certificate chain, trust error and expiry (LDAPS / STARTTLS), save as .cer

## Ideas for later
- Multiple saved profiles with encrypted passwords, write-back (set attribute values)
