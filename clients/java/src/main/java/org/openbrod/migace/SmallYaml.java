package org.openbrod.migace;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The part of YAML that the file of connections of the runner needs: mappings by indentation or in braces, lists in
 * brackets or with dashes, and texts with and without quotes, each in one line. The runner has no dependency, so it
 * reads this itself. Everything it reads knows its line, and what it does not read is refused with the line.
 */
final class SmallYaml {

    private static final String ONLY = " This file takes mappings, lists and texts in one line each.";

    private SmallYaml() {
    }

    /** The file cannot be read. The message starts with the line. */
    static final class Unreadable extends Exception {
        private static final long serialVersionUID = 1L;
        final int line;

        Unreadable(int line, String message) {
            super("line " + line + ": " + message);
            this.line = line;
        }
    }

    abstract static class Node {
        final int line;

        Node(int line) {
            this.line = line;
        }
    }

    static final class Text extends Node {
        final String value;
        /** A text in quotes is a text whatever it says: it is never taken for a word of the file such as "ask". */
        final boolean quoted;

        Text(int line, String value, boolean quoted) {
            super(line);
            this.value = value;
            this.quoted = quoted;
        }
    }

    static final class Sequence extends Node {
        final List<Node> items = new ArrayList<>();

        Sequence(int line) {
            super(line);
        }
    }

    static final class Mapping extends Node {
        final Map<String, Node> entries = new LinkedHashMap<>();
        private final Map<String, Integer> lines = new LinkedHashMap<>();

        Mapping(int line) {
            super(line);
        }

        /** The line of a key of this mapping. */
        int lineOf(String key) {
            return lines.get(key);
        }

        void put(String key, int line, Node value) throws Unreadable {
            if (entries.containsKey(key)) {
                throw new Unreadable(line, "the key \"" + key + "\" stands twice in this mapping; the first is in line " + lines.get(key) + ".");
            }
            entries.put(key, value);
            lines.put(key, line);
        }
    }

    /** A line that holds something, without its indentation. */
    private static final class Line {
        final int number;
        final int indent;
        final String content;

        Line(int number, int indent, String content) {
            this.number = number;
            this.indent = indent;
            this.content = content;
        }

        boolean isItem() {
            return content.equals("-") || content.startsWith("- ");
        }
    }

    static Mapping read(String text) throws Unreadable {
        List<Line> lines = new ArrayList<>();
        String[] all = text.split("\n", -1);
        for (int index = 0; index < all.length; index++) {
            String line = all[index].endsWith("\r") ? all[index].substring(0, all[index].length() - 1) : all[index];
            int indent = 0;
            while (indent < line.length() && line.charAt(indent) == ' ') {
                indent++;
            }
            if (indent < line.length() && line.charAt(indent) == '\t') {
                throw new Unreadable(index + 1, "a tab stands at the start of the line. Indent with spaces.");
            }
            String content = line.substring(indent).trim();
            if (content.equals("---") || content.startsWith("--- ")) {
                throw new Unreadable(index + 1, "a second document (---) is not read." + ONLY);
            }
            if (!content.isEmpty() && content.charAt(0) != '#') {
                lines.add(new Line(index + 1, indent, content));
            }
        }
        Blocks blocks = new Blocks(lines);
        Mapping root = blocks.mapping(0, 1);
        return root;
    }

    /** The lines as mappings and lists by their indentation. */
    private static final class Blocks {
        private final List<Line> lines;
        private int next;

        Blocks(List<Line> lines) {
            this.lines = lines;
        }

        private Line line() {
            return next < lines.size() ? lines.get(next) : null;
        }

        Mapping mapping(int indent, int startsAt) throws Unreadable {
            Mapping mapping = new Mapping(startsAt);
            boolean afterNested = false;
            for (Line line = line(); line != null && line.indent >= indent; line = line()) {
                if (line.indent > indent) {
                    throw new Unreadable(line.number, afterNested ? "the line is indented less than its mapping and more than the one around it."
                        : "the line is indented more than the lines before it, and no key waits for a mapping.");
                }
                Inline inline = new Inline(line.content, line.number);
                String key = inline.key(false);
                next++;
                afterNested = false;
                Line below = line();
                if (!inline.atEnd()) {
                    mapping.put(key, line.number, inline.value(false));
                    inline.end();
                } else if (below != null && below.indent > indent && below.isItem()) {
                    mapping.put(key, line.number, sequence(below.indent, false));
                    afterNested = true;
                } else if (below != null && below.indent > indent) {
                    mapping.put(key, line.number, mapping(below.indent, below.number));
                    afterNested = true;
                } else if (below != null && below.indent == indent && below.isItem()) {
                    mapping.put(key, line.number, sequence(indent, true));
                } else {
                    mapping.put(key, line.number, new Text(line.number, "", false));
                }
            }
            return mapping;
        }

        /** `besideItsKey` is a list whose dashes stand as far left as its key: the next key of the mapping ends it. */
        private Sequence sequence(int indent, boolean besideItsKey) throws Unreadable {
            Sequence sequence = new Sequence(line().number);
            for (Line line = line(); line != null && line.indent >= indent; line = line()) {
                if (line.indent > indent || !line.isItem()) {
                    if (besideItsKey && line.indent == indent) {
                        break;
                    }
                    throw new Unreadable(line.number, "the list has an entry that is no \"- value\".");
                }
                Inline inline = new Inline(line.content.substring(1).trim(), line.number);
                if (inline.atEnd()) {
                    throw new Unreadable(line.number, "the list has an entry that is no \"- value\".");
                }
                if (inline.startsAKey()) {
                    throw new Unreadable(line.number, "a mapping inside a list is not read." + ONLY);
                }
                sequence.items.add(inline.value(false));
                inline.end();
                next++;
            }
            return sequence;
        }
    }

    /** One line, read sign by sign. */
    private static final class Inline {
        private final String text;
        private final int line;
        private int at;

        Inline(String text, int line) {
            this.text = text;
            this.line = line;
        }

        private void spaces() {
            while (at < text.length() && text.charAt(at) == ' ') {
                at++;
            }
        }

        /** Nothing but spaces and a comment is left. */
        boolean atEnd() {
            spaces();
            return at == text.length() || text.charAt(at) == '#';
        }

        void end() throws Unreadable {
            if (!atEnd()) {
                throw new Unreadable(line, "something stands behind the end of the value: \"" + text.substring(at).trim() + "\".");
            }
        }

        /** Whether the line is a "key: value" with a key that has no quotes. */
        boolean startsAKey() {
            return !text.isEmpty() && "\"'[{".indexOf(text.charAt(0)) < 0 && colon(0, false) >= 0;
        }

        /** The place of the colon that ends a key without quotes: one with a space or the end behind it. In braces a comma or the brace ends the search. */
        private int colon(int from, boolean inBraces) {
            for (int index = from; index < text.length(); index++) {
                char sign = text.charAt(index);
                if (inBraces && (sign == ',' || sign == '}')) {
                    return -1;
                }
                if (sign == ':' && (index + 1 == text.length() || text.charAt(index + 1) == ' ')) {
                    return index;
                }
            }
            return -1;
        }

        String key(boolean inBraces) throws Unreadable {
            spaces();
            String key;
            if (at < text.length() && (text.charAt(at) == '"' || text.charAt(at) == '\'')) {
                key = quoted();
                spaces();
                if (at == text.length() || text.charAt(at) != ':') {
                    throw new Unreadable(line, "\"" + text.trim() + "\" is no \"key: value\".");
                }
            } else {
                int colon = colon(at, inBraces);
                if (colon < 0) {
                    int end = at;
                    while (inBraces && end < text.length() && text.charAt(end) != ',' && text.charAt(end) != '}') {
                        end++;
                    }
                    throw new Unreadable(line, "\"" + (inBraces ? text.substring(at, end) : text).trim() + "\" is no \"key: value\".");
                }
                key = text.substring(at, colon).trim();
                at = colon;
            }
            at++;
            return key;
        }

        Node value(boolean inBraces) throws Unreadable {
            spaces();
            char first = text.charAt(at);
            if (first == '"' || first == '\'') {
                return new Text(line, quoted(), true);
            }
            if (first == '[') {
                return list();
            }
            if (first == '{') {
                if (inBraces) {
                    throw new Unreadable(line, "a mapping in braces inside a mapping in braces is not read." + ONLY);
                }
                return braces();
            }
            if (first == '|' || first == '>') {
                throw new Unreadable(line, "a text over several lines (| or >) is not read." + ONLY);
            }
            if (first == '&' || first == '*') {
                throw new Unreadable(line, "an anchor or an alias (& or *) is not read." + ONLY);
            }
            if (first == '!') {
                throw new Unreadable(line, "a tag (!) is not read." + ONLY);
            }
            return new Text(line, plain(inBraces ? ",}" : ""), false);
        }

        /** A text without quotes: up to a comment, or inside brackets and braces up to one of the signs that end an entry. */
        private String plain(String ends) {
            int start = at;
            while (at < text.length() && ends.indexOf(text.charAt(at)) < 0 && !(text.charAt(at) == '#' && at > start && text.charAt(at - 1) == ' ')) {
                at++;
            }
            return text.substring(start, at).trim();
        }

        private String quoted() throws Unreadable {
            char quote = text.charAt(at++);
            StringBuilder value = new StringBuilder();
            while (at < text.length()) {
                char sign = text.charAt(at++);
                if (sign == quote && quote == '\'' && at < text.length() && text.charAt(at) == '\'') {
                    value.append('\'');
                    at++;
                } else if (sign == quote) {
                    return value.toString();
                } else if (sign == '\\' && quote == '"' && at < text.length()) {
                    char escaped = text.charAt(at++);
                    value.append(escaped == 'n' ? '\n' : escaped == 't' ? '\t' : escaped);
                } else {
                    value.append(sign);
                }
            }
            throw new Unreadable(line, "the text in quotes does not end.");
        }

        private Sequence list() throws Unreadable {
            Sequence sequence = new Sequence(line);
            at++;
            while (true) {
                spaces();
                if (at == text.length()) {
                    throw new Unreadable(line, "the list in brackets does not end. A list ends in its line.");
                }
                char sign = text.charAt(at);
                if (sign == ']') {
                    at++;
                    return sequence;
                }
                if (sign == ',') {
                    at++;
                } else if (sign == '"' || sign == '\'') {
                    sequence.items.add(new Text(line, quoted(), true));
                } else if (sign == '[' || sign == '{') {
                    throw new Unreadable(line, (sign == '[' ? "a list" : "a mapping") + " inside a list is not read." + ONLY);
                } else {
                    sequence.items.add(new Text(line, plain(",]"), false));
                }
            }
        }

        private Mapping braces() throws Unreadable {
            Mapping mapping = new Mapping(line);
            at++;
            while (true) {
                spaces();
                if (at == text.length()) {
                    throw new Unreadable(line, "the mapping in braces does not end. A mapping in braces ends in its line.");
                }
                char sign = text.charAt(at);
                if (sign == '}') {
                    at++;
                    return mapping;
                }
                if (sign == ',') {
                    at++;
                } else {
                    String key = key(true);
                    spaces();
                    if (at == text.length()) {
                        throw new Unreadable(line, "the mapping in braces does not end. A mapping in braces ends in its line.");
                    }
                    mapping.put(key, line, value(true));
                }
            }
        }
    }
}
