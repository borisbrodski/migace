package org.openbrod.migace;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Reads JSON: the fingerprint file of a build, and the answers of the API of a cluster. MIG-Ace has no library for
 * it, so that the check and the runner stay small JARs.
 * An object is a {@link Map} in the order of its keys, a list a {@link List}, a text a {@link String}, a whole
 * number a {@link Long}, another number a {@link Double}; {@code true}, {@code false} and {@code null} are themselves.
 */
final class Json {

    /** The text is no JSON. */
    static final class Unreadable extends Exception {
        private static final long serialVersionUID = 1L;

        Unreadable(int at) {
            super("no JSON at character " + (at + 1));
        }
    }

    private final String text;
    private int at;

    private Json(String text) {
        this.text = text;
    }

    static Object read(String text) throws Unreadable {
        Json reader = new Json(text);
        Object value = reader.value();
        reader.space();
        if (reader.at < text.length()) {
            throw new Unreadable(reader.at);
        }
        return value;
    }

    /** The value at a path of keys below an object; nothing where a key is missing or what is there is no object. */
    static Object at(Object root, String... path) {
        Object value = root;
        for (String key : path) {
            value = value instanceof Map ? ((Map<?, ?>) value).get(key) : null;
        }
        return value;
    }

    private void space() {
        while (at < text.length() && " \t\r\n".indexOf(text.charAt(at)) >= 0) {
            at++;
        }
    }

    private char next() throws Unreadable {
        if (at >= text.length()) {
            throw new Unreadable(at);
        }
        return text.charAt(at);
    }

    private Object value() throws Unreadable {
        space();
        char first = next();
        if (first == '{') {
            return object();
        }
        if (first == '[') {
            return list();
        }
        if (first == '"') {
            return string();
        }
        if (first == '-' || Character.isDigit(first)) {
            return number();
        }
        for (String word : new String[] {"true", "false", "null"}) {
            if (text.startsWith(word, at)) {
                at += word.length();
                return word.equals("null") ? null : (Object) word.equals("true");
            }
        }
        throw new Unreadable(at);
    }

    private Map<String, Object> object() throws Unreadable {
        Map<String, Object> object = new LinkedHashMap<>();
        at++;
        space();
        if (next() == '}') {
            at++;
            return object;
        }
        while (true) {
            space();
            if (next() != '"') {
                throw new Unreadable(at);
            }
            String key = string();
            space();
            expect(':');
            object.put(key, value());
            space();
            if (next() == '}') {
                at++;
                return object;
            }
            expect(',');
        }
    }

    private List<Object> list() throws Unreadable {
        List<Object> list = new ArrayList<>();
        at++;
        space();
        if (next() == ']') {
            at++;
            return list;
        }
        while (true) {
            list.add(value());
            space();
            if (next() == ']') {
                at++;
                return list;
            }
            expect(',');
        }
    }

    private void expect(char sign) throws Unreadable {
        if (next() != sign) {
            throw new Unreadable(at);
        }
        at++;
    }

    private String string() throws Unreadable {
        StringBuilder string = new StringBuilder();
        at++;
        while (next() != '"') {
            char character = text.charAt(at++);
            if (character != '\\') {
                string.append(character);
                continue;
            }
            char escaped = next();
            int known = "\"\\/bfnrt".indexOf(escaped);
            if (known >= 0) {
                string.append("\"\\/\b\f\n\r\t".charAt(known));
                at++;
            } else if (escaped == 'u' && at + 5 <= text.length() && text.substring(at + 1, at + 5).matches("[0-9a-fA-F]{4}")) {
                string.append((char) Integer.parseInt(text.substring(at + 1, at + 5), 16));
                at += 5;
            } else {
                throw new Unreadable(at);
            }
        }
        at++;
        return string.toString();
    }

    private Object number() throws Unreadable {
        int start = at;
        while (at < text.length() && "+-.eE0123456789".indexOf(text.charAt(at)) >= 0) {
            at++;
        }
        String number = text.substring(start, at);
        try {
            return number.matches("-?\\d+") ? (Object) Long.valueOf(number) : (Object) Double.valueOf(number);
        } catch (NumberFormatException e) {
            throw new Unreadable(start);
        }
    }
}
