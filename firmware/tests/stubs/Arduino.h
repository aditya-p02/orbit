#pragma once
#include <cstdint>
#include <string>

extern uint32_t test_ms;
inline uint32_t millis() { return test_ms; }
inline void delay(uint32_t ms) { test_ms += ms; }
inline struct {
  std::string input;
  void begin(int) {}
  int available() { return static_cast<int>(input.size()); }
  int read() { char c = input.front(); input.erase(0, 1); return c; }
} Serial;
