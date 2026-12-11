#include <Arduino.h>
#include <stdio.h>
#include <string.h>
#include "orbit_sniffer.h"

// Node B's job: stay locked on ONE channel — the one your demo/test network
// actually broadcasts on — so it never misses anything there, no matter where
// Node A is currently hopped to. Set this to match your test SSID's channel
// before flashing, and re-check it if you change the test network's channel.
#ifndef ORBIT_HOME_CHANNEL
#define ORBIT_HOME_CHANNEL 6
#endif

static char s_command[32];
static uint8_t s_command_len = 0;
static uint32_t s_focus_until_ms = 0;

static void handle_command(const char *line) {
  if (strcmp(line, "HOME") == 0) {
    s_focus_until_ms = 0;
    orbit_sniffer_set_channel(ORBIT_HOME_CHANNEL);
    return;
  }
  unsigned channel = 0, duration_ms = 0;
  char extra = 0;
  if (sscanf(line, "FOCUS %u %u %c", &channel, &duration_ms, &extra) == 2 &&
      channel >= 1 && channel <= 11 && duration_ms >= 1000 && duration_ms <= 15000) {
    orbit_sniffer_set_channel(static_cast<uint8_t>(channel));
    s_focus_until_ms = millis() + duration_ms;
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);

  orbit_sniffer_begin('B');
  orbit_sniffer_set_channel(ORBIT_HOME_CHANNEL);
}

void loop() {
  for (uint8_t i = 0; i < 64 && Serial.available(); ++i) {
    char c = static_cast<char>(Serial.read());
    if (c == '\n') {
      s_command[s_command_len] = '\0';
      handle_command(s_command);
      s_command_len = 0;
    } else if (c >= 32 && c <= 126 && s_command_len < sizeof(s_command) - 1) {
      s_command[s_command_len++] = c;
    } else if (c != '\r') {
      s_command_len = 0;
    }
  }
  if (s_focus_until_ms && static_cast<int32_t>(millis() - s_focus_until_ms) >= 0) {
    s_focus_until_ms = 0;
    orbit_sniffer_set_channel(ORBIT_HOME_CHANNEL);
  }
  orbit_frame_event_t ev;
  for (uint8_t i = 0; i < 64 && orbit_sniffer_poll(ev); ++i) {
    orbit_sniffer_emit(ev);
  }
}
