// Run: g++ -std=c++17 -DORBIT_HOME_CHANNEL=6 -Ifirmware/tests/stubs -Ifirmware/lib/orbit_common firmware/tests/test_node_b_focus.cpp -o /tmp/orbit-focus-test && /tmp/orbit-focus-test
#include <cassert>
#include <vector>
#include "../src/main_node_b.cpp"

uint32_t test_ms = 0;
std::vector<uint8_t> channels;
void orbit_sniffer_begin(char id) { assert(id == 'B'); }
void orbit_sniffer_set_channel(uint8_t channel) { channels.push_back(channel); }
bool orbit_sniffer_poll(orbit_frame_event_t &) { return false; }
void orbit_sniffer_emit(const orbit_frame_event_t &) {}

int main() {
  setup();
  assert(channels.back() == ORBIT_HOME_CHANNEL);
  Serial.input = "FOCUS 11 10000\n";
  loop();
  assert(channels.back() == 11);
  test_ms += 9999;
  loop();
  assert(channels.back() == 11);
  ++test_ms;
  loop();
  assert(channels.back() == ORBIT_HOME_CHANNEL);
  Serial.input = "FOCUS 12 10000\nFOCUS 3 16000\n";
  loop();
  assert(channels.back() == ORBIT_HOME_CHANNEL);
}
