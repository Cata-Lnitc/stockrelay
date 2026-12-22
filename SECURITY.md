# Security and privacy

StockRelay starts with an empty workspace. Do not add account lists, customer records, exports, database dumps, one-time codes, signing materials or local configuration to a fork. Never publish screenshots of a populated workspace.

- The offline demo holds input in memory for one page. Reload the tab to clear it. Use invented labels only.
- Keep local development on loopback. Codes are displayed in the terminal. External messaging is disabled in this mode.
- The API enforces team scope and role permissions. A UI control is only a visual aid. Check server capabilities on every new endpoint.
- Separate browser profiles for independent users. Review stored sessions and drafts on shared devices. Use managed devices or add a platform-protected session store before using sensitive information.
- Keep database backups and application credentials outside the repository. Use a dedicated database and maintain a restore procedure.
- Treat member details, locations and exports as confidential. Minimize collection and define access, retention and deletion rules with the responsible operator.

Report security concerns privately to the repository owner. Include the affected component and a description that does not contain personal data or access credentials.
