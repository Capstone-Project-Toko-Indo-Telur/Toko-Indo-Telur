package id.indotelur.kasir.lokal;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// Only encrypted offline verifiers are persisted. The AES key stays in Android Keystore.
@CapacitorPlugin(name = "OfflineVault")
public class OfflineVault extends Plugin {
    private static final String ALIAS = "indo-telur-offline-v1";

    private SharedPreferences store() {
        return getContext().getSharedPreferences(ALIAS, Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }

    @PluginMethod
    public synchronized void read(PluginCall call) {
        JSObject result = new JSObject();
        try {
            String data = store().getString("data", null);
            if (data != null) {
                byte[] iv = Base64.decode(store().getString("iv", ""), Base64.NO_WRAP);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
                byte[] plaintext = cipher.doFinal(Base64.decode(data, Base64.NO_WRAP));
                result.put("value", new String(plaintext, StandardCharsets.UTF_8));
            }
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Akses offline tidak dapat dibuka. Masuk ulang saat online.");
        }
    }

    @PluginMethod
    public synchronized void write(PluginCall call) {
        try {
            String value = call.getString("value");
            SharedPreferences.Editor edit = store().edit().clear();
            if (value != null) {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key());
                byte[] data = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
                edit.putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP));
                edit.putString("data", Base64.encodeToString(data, Base64.NO_WRAP));
            }
            if (!edit.commit()) throw new IllegalStateException();
            call.resolve();
        } catch (Exception e) {
            call.reject("Akses offline tidak dapat disimpan di HP ini.");
        }
    }
}
