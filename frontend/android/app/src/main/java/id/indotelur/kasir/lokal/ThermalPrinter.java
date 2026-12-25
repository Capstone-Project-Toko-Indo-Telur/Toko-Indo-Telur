package id.indotelur.kasir.lokal;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "ThermalPrinter", permissions = {
    @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT })
})
public class ThermalPrinter extends Plugin {
    private static final UUID SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ScheduledExecutorService worker = Executors.newScheduledThreadPool(2);
    private final AtomicBoolean printing = new AtomicBoolean();
    private volatile BluetoothSocket activeSocket;

    @PluginMethod
    public void listPaired(PluginCall call) {
        withPermission(call);
    }

    @PluginMethod
    public void print(PluginCall call) {
        withPermission(call);
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || getPermissionState("bluetooth") == PermissionState.GRANTED;
    }

    private void withPermission(PluginCall call) {
        if (allowed()) useBluetooth(call);
        else requestPermissionForAlias("bluetooth", call, "useBluetooth");
    }

    @PermissionCallback
    @SuppressLint("MissingPermission")
    private void useBluetooth(PluginCall call) {
        if (!allowed()) {
            call.reject("Izinkan akses Perangkat di sekitar pada pengaturan aplikasi.", "PERMISSION");
            return;
        }
        BluetoothManager manager = getContext().getSystemService(BluetoothManager.class);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null) {
            call.reject("Bluetooth tidak tersedia di perangkat ini.", "UNAVAILABLE");
            return;
        }
        try {
            if (!adapter.isEnabled()) {
                call.reject("Aktifkan Bluetooth HP lalu muat ulang daftar printer.", "DISABLED");
                return;
            }
            JSArray devices = new JSArray();
            for (BluetoothDevice device : adapter.getBondedDevices()) {
                if (device.getType() == BluetoothDevice.DEVICE_TYPE_LE) continue;
                if ("print".equals(call.getMethodName()) && device.getAddress().equals(call.getString("address"))) {
                    send(call, device);
                    return;
                }
                devices.put(new JSObject().put("name", device.getName()).put("address", device.getAddress()));
            }
            if ("listPaired".equals(call.getMethodName())) {
                call.resolve(new JSObject().put("devices", devices));
            } else {
                call.reject("Pasangkan lagi printer lewat pengaturan Bluetooth HP.", "UNPAIRED");
            }
        } catch (SecurityException denied) {
            call.reject("Izinkan akses Perangkat di sekitar pada pengaturan aplikasi.", "PERMISSION");
        }
    }

    @SuppressLint("MissingPermission")
    private void send(PluginCall call, BluetoothDevice device) {
        String text = call.getString("text", "");
        if (text.trim().isEmpty()) {
            call.reject("Isi cetakan kosong.");
            return;
        }
        if (!printing.compareAndSet(false, true)) {
            call.reject("Tunggu cetakan sebelumnya selesai.", "BUSY");
            return;
        }
        worker.execute(() -> {
            boolean started = false;
            ScheduledFuture<?> deadline = null;
            try (BluetoothSocket socket = device.createRfcommSocketToServiceRecord(SERIAL_PORT)) {
                activeSocket = socket;
                // Closing the socket interrupts a blocked connect or write, including on older Android.
                // Long receipts may need substantially more than 20 seconds on small Bluetooth printers.
                // Keep a generous overall timeout while continuing to write in small flushed chunks.
                deadline = worker.schedule(() -> close(socket), 120, TimeUnit.SECONDS);
                socket.connect();
                OutputStream out = socket.getOutputStream();
                byte[] bytes = EscPos58.encode(text);
                started = true;
                final int chunkSize = 512;
                for (int offset = 0; offset < bytes.length; offset += chunkSize) {
                    int length = Math.min(chunkSize, bytes.length - offset);
                    out.write(bytes, offset, length);
                    out.flush();
                    if (offset + length < bytes.length) Thread.sleep(12);
                }
                // Let the printer's input buffer drain before closing RFCOMM.
                Thread.sleep(350);
            } catch (SecurityException denied) {
                call.reject("Izinkan akses Perangkat di sekitar pada pengaturan aplikasi.", "PERMISSION");
                return;
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                call.reject("Pengiriman cetak terhenti. Periksa kertas sebelum mencoba lagi.", "CONNECTION");
                return;
            } catch (IOException error) {
                // A write can fail after a partial print. Never resend automatically.
                call.reject(started ? "Pengiriman terputus. Periksa kertas sebelum mencetak ulang."
                    : "Printer tidak terhubung. Pastikan menyala dan tidak dipakai aplikasi lain.", "CONNECTION");
                return;
            } finally {
                if (deadline != null) deadline.cancel(false);
                activeSocket = null;
                printing.set(false);
            }
            call.resolve();
        });
    }

    private static void close(BluetoothSocket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
            // The print worker reports errors to the caller.
        }
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = call.getBoolean("permissions", false)
            ? new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()))
            : new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Buka pengaturan Bluetooth dari menu HP.");
        }
    }

    @Override
    protected void handleOnDestroy() {
        close(activeSocket);
        worker.shutdownNow();
    }
}
