---
title: How to build a reusable prompt library (with variables)
description: Stop retyping your best prompts. Build a small prompt library with templates and {{variables}} that you can insert into ChatGPT, Claude or Gemini in one keystroke.
date: 2026-12-11
product: cubby
cover: img/cubby/3-prompts
coverAlt: Cubby's prompt menu opened by typing // in a chat box
tags: [Prompts, AI productivity, ChatGPT, Claude, Gemini]
---
Most people have five or six prompts that just work: a code review checklist, a "rewrite this for clarity" instruction, a way to turn messy notes into action items. And most people retype them from memory every time, slightly worse each time.

A prompt library fixes that. Here's how to build one that you'll actually use.

## What makes a good prompt template

A reusable prompt has three parts:

1. **The role or goal.** "Review this code for bugs, edge cases, naming and readability."
2. **The format you want back.** "List issues by severity."
3. **A slot for the input.** Where the code, text or notes go.

That slot is where **variables** come in. Instead of editing the prompt each time, you write `{{code}}` or `{{tone}}` and fill it in when you use it.

## Five templates worth saving

Copy these and adjust them to your style:

- **Explain it simply:** `Explain {{topic}} to someone new to it. Use one simple example and no jargon.`
- **Code review:** `Review this code for bugs, edge cases, naming and readability. List issues by severity. {{code}}`
- **Rewrite for clarity:** `Rewrite the text below in a {{tone}} tone. Keep it short and keep every fact. {{text}}`
- **Notes to action items:** `Turn these notes into action items with an owner and a due date. {{notes}}`
- **Translate and localize:** `Translate into {{language}} and adapt idioms for native readers. {{text}}`

## Insert prompts with // in any chat box

[Cubby](cubby/) turns this into a keystroke. Type `//` in the message box of ChatGPT, Claude, Gemini, Perplexity, Grok, DeepSeek or Google AI Studio, and a small menu of your saved prompts appears. Keep typing to filter, press Enter to insert.

![Typing // opens the prompt menu right inside the chat box](img/cubby/3-prompts-1280.webp)

If the prompt has variables, Cubby asks for each value before inserting. Then you review the text and press send yourself. Cubby never sends anything for you.

- **Free:** up to 15 prompts.
- **Pro:** unlimited prompts and `{{variables}}`.

You can change the trigger from `//` to anything you like in the settings.

## Keep the library small

A prompt library is useful when it's short enough to scan. Every month, delete the prompts you didn't use and rewrite the ones you always edit after inserting. Ten great templates beat a hundred mediocre ones.

Next, learn how to keep the answers those prompts produce: [export ChatGPT and Claude conversations to Markdown, PDF or Word](blog/export-chatgpt-claude-conversations/).
