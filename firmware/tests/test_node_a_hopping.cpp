// Run: g++ -std=c++17 -Ifirmware/tests/stubs -Ifirmware/lib/orbit_common firmware/tests/test_node_a_hopping.cpp -o /tmp/orbit-hop-test && /tmp/orbit-hop-test
#include <cassert>
#include <vector>
#include "../src/main_node_a.cpp"

uint32_t test_ms = 0;
std::vector<uint8_t> channels;
unsigned polls = 0;
void orbit_sniffer_begin(char id) { assert(id == 'A'); }
void orbit_sniffer_set_channel(uint8_t channel) { channels.push_back(channel); }
bool orbit_sniffer_poll(orbit_frame_event_t &) {
  assert(++polls < 1000);  // A continuously full queue must not trap loop().
  return true;
}
void orbit_sniffer_emit(const orbit_frame_event_t &) { test_ms += 50; }

int main() {
  setup();
  for (unsigned i = 0; i < 22; ++i) loop();
  assert(channels.size() == 22);
  for (unsigned i = 0; i < channels.size(); ++i) assert(channels[i] == i % 11 + 1);
}
