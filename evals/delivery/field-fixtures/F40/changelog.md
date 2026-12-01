# Changelog

## 4.3.1 - 2026-10-13
- Fix: device sync retries after gateway timeout (FO-81).
- Fix: duplicate reading suppressed when a meter reports twice inside one minute (FO-84).

## 4.3.0 - 2026-10-09
- Change: consumption is now rounded to the nearest litre per reading instead of per billing period, to match the new tariff tables (BL-52).
- Change: stepped-tariff boundaries are read from the tariff service instead of the local table (BL-53).
- Add: gateway health page.

## 4.2.0 - 2026-09-25
- Add: parallel bill run export for UAT.
- Fix: time zone on readings taken at the clock change.

## 4.1.2 - 2026-09-11
- Fix: meter serial numbers with leading zeros.
