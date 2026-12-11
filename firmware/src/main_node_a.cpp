#include <Arduino.h>
#include "orbit_sniffer.h"
#include <BLEDevice.h>
#include <BLEScan.h>
extern "C" {
#include <esp_wifi.h>
}

// Node A's job: sweep across the 2.4GHz channels for broad coverage.
// Node B (see main_node_b.cpp) stays parked on one fixed channel so nothing
// is ever missed on the channel that matters most during a demo — this two-
// node split is ORBIT's stated mitigation for the single-radio blind-spot
// limitation, not something left unaddressed.

// Channels 12-13 omitted: not part of India's permitted 2.4GHz Wi-Fi channel
// allocation, so real devices won't be on them anyway.
static const uint8_t kChannels[] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11};
static const uint8_t kNumChannels = sizeof(kChannels) / sizeof(kChannels[0]);

// Time spent on each channel before hopping. Shorter = broader coverage per
// second but shorter dwell on any one channel; tune this against how fast
// you need to catch a beacon (default beacon interval is ~100ms, so 300ms
// dwell should catch at least 2-3 beacons per visit under normal conditions).
static const uint16_t kDwellMs = 300;

static uint8_t s_channel_index = 0;
static uint32_t s_last_hop_ms = 0;
static uint32_t s_last_ble_ms = 0;
static BLEScan *s_ble_scan = nullptr;

void setup() {
  Serial.begin(115200);
  delay(500);   // let the serial connection settle before the laptop starts reading

  orbit_sniffer_begin('A');
  orbit_sniffer_set_channel(kChannels[0]);
  BLEDevice::init("");
  s_ble_scan = BLEDevice::getScan();
  s_ble_scan->setActiveScan(false);
  s_ble_scan->setInterval(100);
  s_ble_scan->setWindow(50);
  s_last_hop_ms = millis();
  s_last_ble_ms = millis();
}

void loop() {
  // Node B remains on the protected Wi-Fi channel while Node A briefly scans BLE.
  if (millis() - s_last_ble_ms >= 10000) {
    esp_wifi_set_promiscuous(false);
    BLEScanResults *results = s_ble_scan->start(1, false);
    if (results) {
      int count = results->getCount();
      for (int i = 0; i < count && i < 32; ++i) {
        BLEAdvertisedDevice device = results->getDevice(i);
        Serial.printf("{\"node\":\"A\",\"type\":\"ble\",\"addr\":\"%s\",\"rssi\":%d}\n",
                      device.getAddress().toString().c_str(), device.getRSSI());
      }
      s_ble_scan->clearResults();
    }
    esp_wifi_set_promiscuous(true);
    orbit_sniffer_set_channel(kChannels[s_channel_index]);
    s_last_ble_ms = millis();
    s_last_hop_ms = millis();
  }
  if (millis() - s_last_hop_ms >= kDwellMs) {
    s_channel_index = (s_channel_index + 1) % kNumChannels;
    orbit_sniffer_set_channel(kChannels[s_channel_index]);
    s_last_hop_ms = millis();
  }

  orbit_frame_event_t ev;
  // Recheck the hop deadline even when incoming frames keep the queue full.
  while (millis() - s_last_hop_ms < kDwellMs && orbit_sniffer_poll(ev)) {
    orbit_sniffer_emit(ev);
  }
}
