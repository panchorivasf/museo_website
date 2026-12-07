# Email for museobioacustico.org

**Receiving.** The domain uses Cloudflare Email Routing: its MX records point to Cloudflare, which
forwards `contacto@museobioacustico.org` and other addresses to personal inboxes.

**Sending from the website.** Talleres emails go out through Resend, from
`talleres@museobioacustico.org`, with replies to `contacto@`.

To make contacto@ a real shared mailbox with Google Workspace for Nonprofits (replacing Cloudflare
Email Routing), see [talleres-setup.md](talleres-setup.md). That file also covers setting up Resend.

Check the current records with:

- `nslookup -type=MX museobioacustico.org`
- `nslookup -type=TXT museobioacustico.org`
