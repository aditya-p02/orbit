#pragma once
#include <cstdint>

extern uint32_t test_ms;
inline uint32_t millis() { return test_ms; }
inline void delay(uint32_t ms) { test_ms += ms; }
inline struct { void begin(int) {} } Serial;
