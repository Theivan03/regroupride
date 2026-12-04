package com.regroupride.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MotionPlugin.class); // sensores nativos a alta frecuencia
        registerPlugin(MediaPlugin.class); // música en el mapa: anterior / pausa / siguiente
        registerPlugin(RideAlertsPlugin.class); // avisos del grupo: botones en la pantalla de bloqueo y alarma
        registerPlugin(RideMeshPlugin.class); // grupo sin cobertura: posiciones y avisos por Bluetooth
        super.onCreate(savedInstanceState);
    }
}
