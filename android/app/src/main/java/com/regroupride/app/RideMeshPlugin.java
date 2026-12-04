package com.regroupride.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertisingSet;
import android.bluetooth.le.AdvertisingSetCallback;
import android.bluetooth.le.AdvertisingSetParameters;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Grupo sin cobertura: los móviles se pasan «fichas» de 24 bytes por Bluetooth, sin conectarse entre sí.
 * Aquí solo se emite y se escucha; qué significa cada ficha lo decide la parte web (www/rg-mesh-core.js).
 *
 *  - Emite dos anuncios a la vez: uno normal (lo oye cualquier móvil; una ficha cada vez, rotando) y, si el móvil
 *    lo tiene, otro de largo alcance (Bluetooth 5 «Coded PHY», varias fichas por anuncio).
 *  - Escucha en los dos modos, solo anuncios de esta ruta (filtro por la marca), para que funcione con la pantalla apagada.
 */
@CapacitorPlugin(
    name = "RideMesh",
    permissions = {
        @Permission(alias = "bt", strings = { "android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_ADVERTISE", "android.permission.BLUETOOTH_CONNECT" })
    }
)
public class RideMeshPlugin extends Plugin {
    private static final int COMPANY = 0xFFFF;      // identificador «de pruebas» de Bluetooth: no pertenece a ninguna marca
    private static final int LEN = 24;              // bytes por ficha
    private static final int EXT_MAX = 8;           // fichas por anuncio de largo alcance
    private static final long ROTATE_MS = 450;      // cada cuánto cambia la ficha del anuncio normal
    private static final long FLUSH_MS = 600;       // cada cuánto se pasan a la web las fichas oídas
    private static final long RESCAN_MS = 20 * 60 * 1000L;   // Android degrada las escuchas muy largas: se reinicia antes

    private final Handler h = new Handler(Looper.getMainLooper());
    private BluetoothAdapter adapter;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothLeScanner scanner;
    private AdvertisingSet setLegacy, setExt;
    private boolean running = false, coded = false, receiver = false;
    private byte[] tag = new byte[0];
    private final List<byte[]> records = new ArrayList<>();
    private int rot = 0;
    private final Map<String, Long> seen = new HashMap<>();
    private final List<JSObject> pending = new ArrayList<>();

    private BluetoothAdapter bt() {
        if (adapter == null) {
            try { BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE); adapter = m == null ? null : m.getAdapter(); } catch (Exception e) { adapter = null; }
        }
        return adapter;
    }
    private boolean granted() {
        Context c = getContext();
        if (Build.VERSION.SDK_INT >= 31) {
            return ContextCompat.checkSelfPermission(c, "android.permission.BLUETOOTH_SCAN") == PackageManager.PERMISSION_GRANTED
                && ContextCompat.checkSelfPermission(c, "android.permission.BLUETOOTH_ADVERTISE") == PackageManager.PERMISSION_GRANTED
                && ContextCompat.checkSelfPermission(c, "android.permission.BLUETOOTH_CONNECT") == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    @SuppressLint("MissingPermission")
    private JSObject state() {
        JSObject o = new JSObject();
        BluetoothAdapter a = bt();
        boolean le = getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
        boolean on = false, adv = false, cod = false;
        try { on = a != null && a.isEnabled(); } catch (Exception e) { on = false; }
        try { adv = a != null && on && a.getBluetoothLeAdvertiser() != null; } catch (Exception e) { adv = false; }
        try { cod = a != null && on && a.isLeCodedPhySupported() && a.isLeExtendedAdvertisingSupported(); } catch (Exception e) { cod = false; }
        o.put("supported", a != null && le);
        o.put("enabled", on);
        o.put("granted", granted());
        o.put("canAdvertise", adv);
        o.put("coded", cod);
        o.put("running", running);
        return o;
    }

    @PluginMethod
    public void status(PluginCall call) { call.resolve(state()); }

    /** Pide el permiso de «dispositivos cercanos» (Android 12 o más; antes basta con el de ubicación, que ya tiene la app). */
    @PluginMethod
    public void request(PluginCall call) {
        if (granted() || Build.VERSION.SDK_INT < 31) { call.resolve(state()); return; }
        requestPermissionForAlias("bt", call, "permDone");
    }
    @PermissionCallback
    private void permDone(PluginCall call) { call.resolve(state()); }

    /** Enciende el Bluetooth con la ventana del sistema (el usuario la acepta o no). */
    @SuppressLint("MissingPermission")
    @PluginMethod
    public void enable(PluginCall call) {
        BluetoothAdapter a = bt();
        if (a == null) { call.resolve(state()); return; }
        boolean on; try { on = a.isEnabled(); } catch (Exception e) { on = false; }
        if (on || !granted()) { call.resolve(state()); return; }
        try { startActivityForResult(call, new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "enableDone"); }
        catch (Exception e) { call.resolve(state()); }
    }
    @ActivityCallback
    private void enableDone(PluginCall call, ActivityResult result) { if (call != null) call.resolve(state()); }

    /** start({ tag: base64 de 2 bytes }) — empieza a emitir y a escuchar para esa ruta. */
    @PluginMethod
    public void start(PluginCall call) {
        byte[] t;
        try { t = Base64.decode(call.getString("tag", ""), Base64.DEFAULT); } catch (Exception e) { t = new byte[0]; }
        if (t.length != 2) { call.reject("tag"); return; }
        if (running) stopAll();
        tag = t;
        if (!receiver) {
            try { ContextCompat.registerReceiver(getContext(), stateRx, new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED), ContextCompat.RECEIVER_NOT_EXPORTED); receiver = true; } catch (Exception e) { receiver = false; }
        }
        running = true;
        boolean ok = startAll();
        JSObject o = state(); o.put("started", ok); call.resolve(o);
    }

    /** set({ records: [base64 de 24 bytes, ...] }) — lo que hay que emitir, por orden de importancia. */
    @PluginMethod
    public void set(PluginCall call) {
        JSArray arr = call.getArray("records");
        List<byte[]> next = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try { byte[] b = Base64.decode(arr.getString(i), Base64.DEFAULT); if (b.length == LEN) next.add(b); } catch (Exception e) { /* se ignora */ }
            }
        }
        synchronized (records) { records.clear(); records.addAll(next); }
        if (running) push();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        running = false; stopAll();
        if (receiver) { try { getContext().unregisterReceiver(stateRx); } catch (Exception e) { /* nada */ } receiver = false; }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        running = false; stopAll();
        if (receiver) { try { getContext().unregisterReceiver(stateRx); } catch (Exception e) { /* nada */ } receiver = false; }
    }

    private final BroadcastReceiver stateRx = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            int st = i.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR);
            if (st == BluetoothAdapter.STATE_ON) { if (running) { stopAll(); startAll(); } notifyState(); }
            else if (st == BluetoothAdapter.STATE_OFF) { setLegacy = null; setExt = null; scanner = null; advertiser = null; notifyState(); }
        }
    };
    private void notifyState() { try { notifyListeners("state", state()); } catch (Exception e) { /* nada */ } }

    /* ---------- emitir ---------- */
    private AdvertiseData data(List<byte[]> list) {
        int n = 0; for (byte[] b : list) n += b.length;
        byte[] all = new byte[n]; int p = 0;
        for (byte[] b : list) { System.arraycopy(b, 0, all, p, b.length); p += b.length; }
        AdvertiseData.Builder d = new AdvertiseData.Builder().setIncludeDeviceName(false).setIncludeTxPowerLevel(false);
        if (n > 0) d.addManufacturerData(COMPANY, all); else d.addManufacturerData(COMPANY, tag);
        return d.build();
    }
    private List<byte[]> legacyNow() {
        List<byte[]> one = new ArrayList<>();
        synchronized (records) {
            if (!records.isEmpty()) {
                // la mía (la primera) sale una de cada dos veces; las demás, por turno
                int n = records.size(), i = (rot % 2 == 0 || n == 1) ? 0 : 1 + ((rot / 2) % (n - 1));
                one.add(records.get(i));
            }
        }
        return one;
    }
    private List<byte[]> extNow() {
        List<byte[]> many = new ArrayList<>();
        synchronized (records) {
            int n = records.size();
            if (n > 0) {
                many.add(records.get(0));
                int rest = n - 1, room = EXT_MAX - 1;
                for (int j = 0; j < Math.min(rest, room); j++) many.add(records.get(1 + ((rot / 2 + j) % rest)));
            }
        }
        return many;
    }
    @SuppressLint("MissingPermission")
    private void push() {
        try { if (setLegacy != null) setLegacy.setAdvertisingData(data(legacyNow())); } catch (Exception e) { /* nada */ }
        try { if (setExt != null) setExt.setAdvertisingData(data(extNow())); } catch (Exception e) { /* nada */ }
    }
    private final Runnable rotate = new Runnable() {
        @Override public void run() { if (!running) return; rot++; push(); h.postDelayed(this, ROTATE_MS); }
    };
    private final AdvertisingSetCallback cbLegacy = new AdvertisingSetCallback() {
        @Override public void onAdvertisingSetStarted(AdvertisingSet s, int tx, int status) { if (status == ADVERTISE_SUCCESS) setLegacy = s; }
        @Override public void onAdvertisingSetStopped(AdvertisingSet s) { setLegacy = null; }
    };
    private final AdvertisingSetCallback cbExt = new AdvertisingSetCallback() {
        @Override public void onAdvertisingSetStarted(AdvertisingSet s, int tx, int status) { if (status == ADVERTISE_SUCCESS) setExt = s; else coded = false; }
        @Override public void onAdvertisingSetStopped(AdvertisingSet s) { setExt = null; }
    };

    /* ---------- escuchar ---------- */
    private final ScanCallback scanCb = new ScanCallback() {
        @Override public void onScanResult(int type, ScanResult r) { heard(r); }
        @Override public void onBatchScanResults(List<ScanResult> rs) { for (ScanResult r : rs) heard(r); }
        @Override public void onScanFailed(int code) { /* se reintenta en el siguiente reinicio */ }
    };
    private void heard(ScanResult r) {
        if (!running || r == null) return;
        ScanRecord rec = r.getScanRecord(); if (rec == null) return;
        byte[] m = rec.getManufacturerSpecificData(COMPANY); if (m == null || m.length < LEN) return;
        long now = System.currentTimeMillis();
        boolean long_ = false;
        try { long_ = Build.VERSION.SDK_INT >= 26 && r.getPrimaryPhy() == BluetoothDevice.PHY_LE_CODED; } catch (Exception e) { long_ = false; }
        synchronized (pending) {
            for (int p = 0; p + LEN <= m.length; p += LEN) {
                if (m[p] != tag[0] || m[p + 1] != tag[1]) continue;
                byte[] one = new byte[LEN]; System.arraycopy(m, p, one, 0, LEN);
                String k = Base64.encodeToString(one, Base64.NO_WRAP);
                Long last = seen.get(k);
                if (last != null && now - last < 1500) continue;     // la misma ficha oída varias veces seguidas
                seen.put(k, now);
                JSObject o = new JSObject(); o.put("d", k); o.put("rssi", r.getRssi()); o.put("far", long_);
                pending.add(o);
            }
            if (seen.size() > 600) { Iterator<Map.Entry<String, Long>> it = seen.entrySet().iterator(); while (it.hasNext()) { if (now - it.next().getValue() > 20000) it.remove(); } }
        }
    }
    private final Runnable flush = new Runnable() {
        @Override public void run() {
            if (!running) return;
            JSArray list = null;
            synchronized (pending) { if (!pending.isEmpty()) { list = new JSArray(); for (JSObject o : pending) list.put(o); pending.clear(); } }
            if (list != null) { JSObject o = new JSObject(); o.put("list", list); try { notifyListeners("packets", o); } catch (Exception e) { /* nada */ } }
            h.postDelayed(this, FLUSH_MS);
        }
    };
    private final Runnable rescan = new Runnable() {
        @Override public void run() { if (!running) return; stopScan(); startScan(); h.postDelayed(this, RESCAN_MS); }
    };
    @SuppressLint("MissingPermission")
    private void startScan() {
        try {
            BluetoothAdapter a = bt(); if (a == null || !a.isEnabled()) return;
            scanner = a.getBluetoothLeScanner(); if (scanner == null) return;
            ScanSettings.Builder sb = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).setReportDelay(0);
            if (Build.VERSION.SDK_INT >= 26) { sb.setLegacy(false); sb.setPhy(ScanSettings.PHY_LE_ALL_SUPPORTED); }
            ScanFilter f = new ScanFilter.Builder().setManufacturerData(COMPANY, tag, new byte[] { (byte) 0xFF, (byte) 0xFF }).build();
            scanner.startScan(Collections.singletonList(f), sb.build(), scanCb);
        } catch (Exception e) { /* sin permiso o Bluetooth apagado: se queda sin escuchar */ }
    }
    @SuppressLint("MissingPermission")
    private void stopScan() { try { if (scanner != null) scanner.stopScan(scanCb); } catch (Exception e) { /* nada */ } scanner = null; }

    /* ---------- todo junto ---------- */
    @SuppressLint("MissingPermission")
    private boolean startAll() {
        h.removeCallbacks(rotate); h.removeCallbacks(flush); h.removeCallbacks(rescan);
        if (!granted()) return false;
        BluetoothAdapter a = bt();
        boolean on; try { on = a != null && a.isEnabled(); } catch (Exception e) { on = false; }
        if (!on) return false;
        try {
            advertiser = a.getBluetoothLeAdvertiser();
            if (advertiser != null) {
                AdvertisingSetParameters legacy = new AdvertisingSetParameters.Builder().setLegacyMode(true).setConnectable(false).setScannable(false)
                    .setInterval(AdvertisingSetParameters.INTERVAL_LOW).setTxPowerLevel(AdvertisingSetParameters.TX_POWER_HIGH).build();
                advertiser.startAdvertisingSet(legacy, data(legacyNow()), null, null, null, cbLegacy);
                coded = false;
                try { coded = a.isLeCodedPhySupported() && a.isLeExtendedAdvertisingSupported(); } catch (Exception e) { coded = false; }
                if (coded) {
                    try {
                        AdvertisingSetParameters ext = new AdvertisingSetParameters.Builder().setLegacyMode(false).setConnectable(false).setScannable(false)
                            .setPrimaryPhy(BluetoothDevice.PHY_LE_CODED).setSecondaryPhy(BluetoothDevice.PHY_LE_CODED)
                            .setInterval(AdvertisingSetParameters.INTERVAL_MEDIUM).setTxPowerLevel(AdvertisingSetParameters.TX_POWER_HIGH).build();
                        advertiser.startAdvertisingSet(ext, data(extNow()), null, null, null, cbExt);
                    } catch (Exception e) { coded = false; }
                }
            }
        } catch (Exception e) { /* este móvil no puede emitir: al menos escucha */ }
        startScan();
        h.postDelayed(rotate, ROTATE_MS); h.postDelayed(flush, FLUSH_MS); h.postDelayed(rescan, RESCAN_MS);
        return true;
    }
    @SuppressLint("MissingPermission")
    private void stopAll() {
        h.removeCallbacks(rotate); h.removeCallbacks(flush); h.removeCallbacks(rescan);
        stopScan();
        try { if (advertiser != null) { advertiser.stopAdvertisingSet(cbLegacy); advertiser.stopAdvertisingSet(cbExt); } } catch (Exception e) { /* nada */ }
        setLegacy = null; setExt = null; advertiser = null;
        synchronized (pending) { pending.clear(); seen.clear(); }
    }
}
