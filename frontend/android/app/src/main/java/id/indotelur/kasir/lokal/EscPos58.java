package id.indotelur.kasir.lokal;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;

final class EscPos58 {
    private static final int COLUMNS = 32;

    static byte[] encode(String text) {
        // ESC @ resets alignment and font size. Only our own commands may reach the printer.
        StringBuilder output = new StringBuilder("\u001b@");
        String printable = Normalizer.normalize(text, Normalizer.Form.NFD)
            .replaceAll("\\p{M}+", "")
            .replace('\u00a0', ' ')
            .replaceAll("[\\p{Cc}&&[^\n]]", " ")
            .replaceAll("[^\n -~]", "?");
        for (String line : printable.split("\n", -1)) {
            while (line.length() > COLUMNS) {
                int split = line.lastIndexOf(' ', COLUMNS);
                if (split < 1 || line.substring(0, split).trim().isEmpty()) split = COLUMNS;
                output.append(line, 0, split).append('\n');
                line = line.substring(split).trim();
            }
            output.append(line).append('\n');
        }
        output.append("\n\n\n");
        return output.toString().getBytes(StandardCharsets.US_ASCII);
    }
}
