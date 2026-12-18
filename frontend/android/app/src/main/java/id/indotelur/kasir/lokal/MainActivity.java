package id.indotelur.kasir.lokal;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(KasirDevice.class);
        registerPlugin(AppUpdater.class);
        registerPlugin(OfflineVault.class);
        registerPlugin(ThermalPrinter.class);
        super.onCreate(state);
    }
}
