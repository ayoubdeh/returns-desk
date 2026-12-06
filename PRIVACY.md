# Returns Desk: privacy policy

Last updated: 6 December 2026

Returns Desk is a Forge app that runs on Atlassian's infrastructure ("Runs on Atlassian").

- **Data we store:** the return facts you enter or confirm (order reference, dates, category, reason, condition, price, customer first name, reply language), the policy verdict and the decision history. They are stored as a Jira issue property on the ticket itself. The return policy settings are stored in Forge storage for your site.
- **Where it lives:** only in your Atlassian site. The app makes no calls to external services and sends no data outside Atlassian.
- **AI:** the Rovo agent uses Atlassian Rovo, under Atlassian's terms and your organisation's Rovo settings. The app does not call any other AI provider.
- **Access:** all Jira calls run as the current user, so Jira's normal permissions apply. Only Jira administrators can change the return policy.
- **Deletion:** uninstalling the app removes its Forge storage. Issue properties can be deleted together with the issues, or through the Jira REST API.
- **Contact:** open an issue at https://github.com/ayoubdeh/returns-desk/issues.
