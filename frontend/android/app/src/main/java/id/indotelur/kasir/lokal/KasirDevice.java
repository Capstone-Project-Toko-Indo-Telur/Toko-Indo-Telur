package id.indotelur.kasir.lokal;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.ClipData;
import android.net.Uri;
import androidx.core.content.FileProvider;
import android.print.PrintManager;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.util.UUID;

@CapacitorPlugin(name = "KasirDevice")
public class KasirDevice extends Plugin {
    @PluginMethod
    public void sharePdf(PluginCall call) {
        try {
            String encoded = call.getString("content");
            if (encoded == null || encoded.length() > 20000000) {
                call.reject("Ukuran PDF tidak valid.");
                return;
            }
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            if (bytes.length < 5 || bytes[0] != '%' || bytes[1] != 'P' ||
                bytes[2] != 'D' || bytes[3] != 'F' || bytes[4] != '-') {
                call.reject("File nota harus berupa PDF.");
                return;
            }
            File directory = new File(getContext().getCacheDir(), "receipt-pdf");
            if (!directory.isDirectory() && !directory.mkdirs()) throw new java.io.IOException();
            File[] previous = directory.listFiles();
            if (previous != null) for (File file : previous) {
                if (file.isFile() && file.lastModified() < System.currentTimeMillis() - 86400000L) file.delete();
            }
            String name = call.getString("name", "Nota.pdf").replaceAll("[^a-zA-Z0-9._-]", "-");
            File pdf = new File(directory, UUID.randomUUID() + "-" + name);
            try (FileOutputStream output = new FileOutputStream(pdf)) { output.write(bytes); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", pdf);
            Intent share = new Intent(Intent.ACTION_SEND)
                .setType("application/pdf")
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            share.setClipData(ClipData.newRawUri("Nota PDF", uri));
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(Intent.createChooser(share, "Bagikan nota PDF"));
                    call.resolve();
                } catch (RuntimeException error) {
                    call.reject("Menu berbagi Android tidak tersedia.", error);
                }
            });
        } catch (Exception error) {
            call.reject("PDF nota gagal disiapkan.", error);
        }
    }

    @PluginMethod
    public void systemPrint(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                manager.print("Nota", getBridge().getWebView().createPrintDocumentAdapter("Nota"), null);
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("Layanan cetak Android belum tersedia.", e);
            }
        });
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("name"));
        startActivityForResult(call, intent, "fileSelected");
    }

    @ActivityCallback
    private void fileSelected(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Penyimpanan file dibatalkan.", "CANCELLED");
            return;
        }
        try (OutputStream output = getContext().getContentResolver().openOutputStream(result.getData().getData(), "wt")) {
            output.write(Base64.decode(call.getString("content"), Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject("File gagal ditulis.", e);
        }
    }
}
