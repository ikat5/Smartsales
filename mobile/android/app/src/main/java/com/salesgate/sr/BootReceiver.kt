package com.salesgate.sr

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The phone was switched on again during work. Android lets no app start tracking from here, so a message asks the salesman to open the app. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action == Intent.ACTION_BOOT_COMPLETED && (c.applicationContext as App).store.work != Work.IDLE) c.askToOpen()
    }
}
