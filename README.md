# Selthis for AI assistants

Selthis (https://selthis.com/) is a free, private website that helps you decide whether a purchase is worth it. You pick what you want to buy, type the price and answer 10 quick questions. Selthis gives a score from 0 to 100, one of 21 humorous verdicts, the money math (per month, per year and over 10 years) and a research finding about how we decide to spend.

This plugin brings Selthis to your assistant. The assistant asks the same questions, with the site's own words, and calculates the result with the same engine the site uses. Every answer ends with a link to your full result on Selthis, where you can see the score meter and share an image of your verdict.

- **Languages:** English, Português, Español, Deutsch, Français, Italiano, 日本語, 中文, 한국어, العربية, Nederlands, Polski.
- **What it runs and reads:** a Node.js script that works offline, with the questions, the engine and the texts packaged here. If your assistant can open web pages, it may read the public files at https://selthis.com/ai/index.json to check whether this plugin is up to date; it sends nothing to Selthis.
- **Privacy:** Selthis receives nothing from your conversation, which stays between you and your assistant, under its own terms. The Selthis website itself uses no AI and talks to no AI. The full-result link keeps your answers after the “#”, a part of the address that browsers never send to the server, and the site clears it as soon as it opens.
- **No ads, no sign-up:** Selthis is free and runs on donations. If it helped, you can chip in from about $5 (R$ 29 in Brazilian reais). Stripe: https://donate.stripe.com/00w3cvdAJ0u49K99Nv4AU00
- **Not financial advice:** Selthis is a serious game for thinking before buying.

Contact: contact@selthis.com · Version 2.30.0

This repository is generated from the private source of Selthis and published as is, so that anyone can see exactly what the plugin runs. Pull requests are not merged. To report a security problem, see SECURITY.md.
