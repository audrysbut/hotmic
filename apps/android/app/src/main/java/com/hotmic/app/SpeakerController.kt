package com.hotmic.app

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build

/**
 * Earpiece ↔ loudspeaker routing — the one piece of HotMic that cannot exist
 * in a browser: Android exposes no `setSinkId`/output enumeration to web
 * pages (crbug.com/41276355, open since 2016), so it lives in native code
 * and the page drives it through the JS bridge.
 */
class SpeakerController(context: Context) {

    private val audio =
        context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    /**
     * False while headphones/Bluetooth are connected — routing to the
     * loudspeaker then would be wrong (and the OS would ignore it anyway).
     */
    fun available(): Boolean = !externalOutputConnected()

    /** Apply the requested mode; returns the state actually in effect. */
    fun setSpeaker(on: Boolean): Boolean {
        if (!available()) return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (on) {
                val speaker = audio.availableCommunicationDevices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                } ?: return false
                audio.setCommunicationDevice(speaker)
                true
            } else {
                audio.clearCommunicationDevice()
                true
            }
        } else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = on
            true
        }
    }

    fun isSpeakerOn(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audio.communicationDevice?.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        } else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn
        }

    private fun externalOutputConnected(): Boolean =
        audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { d ->
            d.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                d.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                d.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                d.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                d.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                d.type == AudioDeviceInfo.TYPE_BLE_SPEAKER
        }
}
