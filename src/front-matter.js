// Match a complete Obsidian properties block at the start of a note.
// [0] includes both delimiters and [1] contains the YAML. An immediate
// closing line means empty properties. Never skip a line starting with
// three dashes to find a later divider in the body. Decline unfamiliar
// closing suffixes instead of silently removing them during a rewrite.
module.exports=/^\uFEFF?---[ \t]*\r?\n((?:(?!---)[^\n]*\n)*)---[ \t]*(?:\r?\n|$)/;
