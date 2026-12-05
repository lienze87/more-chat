---
name: write-good-documentation
description: Draft, rewrite, and review technical documentation such as Markdown guides, READMEs, tutorials, API docs, notebook prose, and internal how-to articles. Use when Codex needs to make documentation easier to skim, clearer to read, more consistent, more broadly helpful to mixed-skill readers, or safer by removing bad practices and filling in missing setup guidance.
---

# Write Good Documentation

Draft documentation so readers can find the answer quickly, understand it on the first pass, and leave with fewer unanswered questions.

Treat documentation as a reader-efficiency problem. Optimize for skimming, clarity, and usefulness before elegance.

## Workflow

1. Identify the reader task.
   - Infer what the reader is trying to do, not just what topic the document mentions.
   - Preserve the fastest path to success for that task.
   - Prefer common problems over edge cases when deciding what deserves space near the top.

2. Put the answer near the top.
   - Lead with takeaways, outcomes, or the quickest working procedure.
   - Do not build suspense or explain the process before the result.
   - Start sections with topic sentences that still make sense when skimmed in isolation.

3. Restructure for skimming.
   - Split content into sections with useful titles.
   - Prefer section titles that say something concrete, not abstract nouns like "Results" or "Notes".
   - Add a table of contents when the document is long enough that readers will jump around.
   - Keep paragraphs short.
   - Use bullets, tables, and bold text to surface important information.
   - Put topic words early in headings and topic sentences.

4. Tighten the prose.
   - Prefer short, direct sentences.
   - Cut filler, hedging, and unnecessary adverbs.
   - Rewrite ambiguous phrasing so the sentence parses cleanly on the first read.
   - Reduce left-branching sentences when a right-branching rewrite is easier to follow.
   - Avoid vague demonstratives like "this" when a concrete noun is better.
   - Keep terminology, capitalization, punctuation, and naming conventions consistent.
   - Do not tell readers what they think, want, or need.

5. Make the document broadly helpful.
   - Write simply enough for readers with limited background knowledge or English fluency.
   - Expand abbreviations unless the abbreviation is clearly the better term.
   - Explain likely setup blockers when the cost to advanced readers is low.
   - Prefer terminology that is specific and self-explanatory.
   - Keep code examples self-contained, portable, and light on dependencies.
   - Never teach bad habits such as hard-coding secrets.
   - Use a short broad opening when it helps orient readers before a narrow topic.

6. Review the document against the checklist below.
   - Revise structure first, then sentence quality, then completeness.
   - Break any guideline only when doing so is clearly better for the reader.

## Revision Checklist

- Surface the main takeaway or fastest path near the top.
- Write section titles that communicate meaning on their own.
- Keep paragraphs short enough to skim quickly.
- Start sections and paragraphs with standalone topic sentences.
- Put topic words early so readers can classify content quickly.
- Replace walls of text with bullets or tables where they improve lookup speed.
- Bold only the information that deserves visual emphasis.
- Split long or overloaded sentences.
- Replace ambiguous wording and vague references.
- Standardize terminology, capitalization, and formatting.
- Expand unexplained abbreviations.
- Add missing setup or troubleshooting details that could block a beginner.
- Keep examples general, minimal, and safe.
- Remove instructions that model bad security or developer habits.

## Common Fixes

- If a heading is a noun like "Overview", "Results", or "Details", rewrite it as a meaningful statement when possible.
- If a paragraph mixes multiple ideas, split it and give each paragraph a clear first sentence.
- If a sentence begins with context and reveals the subject late, move the subject earlier.
- If a transition uses "this", "that", or "these", name the specific concept instead.
- If a document assumes too much background knowledge, add one short explanatory sentence rather than a long digression.
- If a code example requires extra packages or hidden setup, simplify it or document the setup inline.

## Reference

Read [references/what-makes-documentation-good.md](references/what-makes-documentation-good.md) when you need fuller examples or want the underlying guidance expanded beyond this execution checklist.
