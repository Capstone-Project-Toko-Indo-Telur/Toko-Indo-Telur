package id.indotelur.kasir.lokal;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.print.PrintManager;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;

@CapacitorPlugin(name = "KasirDevice")
public class KasirDevice extends Plugin {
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
