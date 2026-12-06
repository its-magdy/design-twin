# What changed — billing-after.json vs billing-before.json

## Changed
- **Billing > Header** (`620:2`, text)
  - `text`: Billing → Plan & billing
- **Billing > Plan card** (`620:5`, layout)
  - `layout.padding[0]`: 16 → 20
  - `layout.padding[1]`: 16 → 20
  - `layout.padding[2]`: 16 → 20
  - `layout.padding[3]`: 16 → 20
- **Billing > Plan card > Trial notice** (`620:7`, visibility)
  - `hidden`: — → true
- **Billing > Plan card > Upgrade button** (`620:8`, paint)
  - `fills[0].color`: #5B5FC7 → #4F46E5
  - `fills[0].tokens`: {"color":"Brand/Primary"} → —

## Added (each stands for its whole subtree)
- **Billing > Invoice history** (`620:12`, FRAME)

## Removed (each stands for its whole subtree)
- **Billing > Promo banner** (`620:3`, FRAME)

