---
title: How to search all your AI chat history in one place
description: Searching ChatGPT, Claude and Gemini one by one is slow. Here's how to search every AI conversation at once, including the full text, and keep it private.
date: 2026-12-11
product: cubby
cover: img/cubby/2-search
coverAlt: Cubby search results with the matching words highlighted
tags: [AI productivity, Search, ChatGPT, Claude]
---
You remember the answer. You remember roughly when. What you don't remember is *which* AI gave it to you. So you open ChatGPT's search, then Claude's, then scroll through Gemini, and ten minutes later you ask the question again.

Here's how to make every AI conversation searchable from one box.

## Why built-in search isn't enough

Each AI app searches only its own history. And most of them match titles better than the actual content, which is a problem because chat titles are generated automatically and often say little about what was discussed.

What you actually want is:

- **One search box for every platform.**
- **Results as you type**, letter by letter.
- **Matches in the full text**, not just titles.
- **Typo tolerance**, because you'll misspell "authentication" at least once.

## Searching everything with Cubby

[Cubby](cubby/) keeps a local index of the chats you open on ChatGPT, Claude, Gemini, Perplexity, Grok, DeepSeek and Google AI Studio. Type in the search box at the top of the panel and results appear instantly, with the matching words highlighted.

![Cubby search highlights matches in titles and message text](img/cubby/2-search-1280.webp)

- **Free:** search the titles of every chat you've opened, across all platforms.
- **Pro:** search the full message text, and filter by platform, folder, tag or date ("only Claude chats in the Launch folder from the last 30 days").

Search is accent- and case-insensitive, so "mulakat" finds "Mülakatı" and "resume" finds "Résumé".

## Make your chats easier to find later

A few small habits make search far more useful:

1. **Rename important chats.** A title like "Pricing page copy, final" beats "Help with text".
2. **Use one or two tags.** Tags like `sql` or `copy` are short and filterable.
3. **Star the chats you'll come back to.** The Recent tab can show starred chats only.
4. **Open old chats once.** Cubby indexes a conversation when you open it, so open the old ones you care about and they become searchable.

## Private by design

Your search index lives in your browser (IndexedDB), on your device. Nothing is uploaded, and you can turn off saving message text at any time in Cubby's settings. See the [privacy policy](cubby/privacy/) for details.

Want to reuse your best prompts as easily as you find old chats? Read [how to build a reusable prompt library](blog/build-a-reusable-prompt-library/).
