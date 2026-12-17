#pragma once
// Pins from Waveshare's board_config/pin_config.h (ESP32-S3-Touch-AMOLED-2.06).

// AMOLED (CO5300, QSPI)
#define LCD_SDIO0 4
#define LCD_SDIO1 5
#define LCD_SDIO2 6
#define LCD_SDIO3 7
#define LCD_SCLK 11
#define LCD_CS 12
#define LCD_RESET 8
#define LCD_WIDTH 410
#define LCD_HEIGHT 502
#define LCD_COL_OFFSET 22

// Shared I2C bus: touch FT3168, PMU AXP2101, RTC PCF85063, IMU QMI8658, codec ES8311 -- and our BME690.
#define IIC_SDA 15
#define IIC_SCL 14
#define TP_INT 38
#define TP_RESET 9

// Audio: ES8311 codec (I2C 0x18) over I2S + speaker amp enable. From Waveshare's 08_ES8311 example
// (i2s.setPins(41, 45, 40, 42, 16) and pinMode(46) HIGH) - not in their pin_config.h.
#define I2S_BCLK 41
#define I2S_WS 45
#define I2S_DOUT 40
#define I2S_DIN 42
#define I2S_MCLK 16
#define PA_EN 46
