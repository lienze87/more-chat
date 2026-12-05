# What Makes Documentation Good

Use this reference when a documentation task needs more nuance than the main skill checklist.

## Table of Contents

1. Make docs easy to skim
2. Write well
3. Be broadly helpful
4. Break rules when they stop helping

## Make docs easy to skim

- Split content into sections with descriptive titles.
- Prefer titles that communicate a takeaway, not just a category.
- Add a table of contents for longer documents.
- Keep paragraphs short.
- Start sections and paragraphs with topic sentences that make sense on their own.
- Put topic words early so readers can identify relevance quickly.
- Put the most important information first.
- Use bullets and tables for faster lookup.
- Bold important text when it improves discoverability.

Example:

- Weaker heading: `Results`
- Stronger heading: `Streaming reduced time to first token by 50%`

Example:

- Weaker topic sentence: `Building on top of this, let's now talk about a faster way.`
- Stronger topic sentence: `Vector databases speed up embeddings search.`

## Write well

- Keep sentences simple.
- Cut filler and unnecessary modifiers.
- Prefer wording that can be parsed unambiguously.
- Reduce left-branching sentence structure when a clearer alternative exists.
- Avoid vague demonstrative pronouns, especially across sentence boundaries.
- Keep terminology and formatting consistent.
- Avoid telling readers what they think, want, or need.

Example:

- Harder to parse: `Title sections with sentences.`
- Easier to parse: `Write section titles as sentences.`

Example:

- Harder to follow: `You need flour, eggs, milk, butter and a dash of salt to make pancakes.`
- Easier to follow: `To make pancakes, you need flour, eggs, milk, butter, and a dash of salt.`

## Be broadly helpful

- Write simply enough for non-native readers and confused beginners.
- Avoid abbreviations when spelling them out costs little.
- Explain likely setup or environment problems before they block readers.
- Prefer specific, self-explanatory terminology over insider jargon.
- Keep examples general, self-contained, and exportable.
- Prioritize common, high-value topics.
- Avoid teaching bad habits such as storing API keys in code.
- Consider starting narrow topics with a broad grounding sentence when that increases reader confidence.

Example:

- Prefer `instruction following` over `IF`.
- Prefer `retrieval-augmented generation` over `RAG` unless the shorter term is already established for the audience.

## Break rules when they stop helping

Documentation is an empathy exercise. Follow the rules when they help the reader, and break them when a different choice is more useful.
