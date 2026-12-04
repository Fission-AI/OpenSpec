
### Both agents

| comparison | cells | hidden-test share | resolved | blind quality | tests broken | output tokens | tool calls | cost (Claude) |
|---|---|---|---|---|---|---|---|---|
| noise floor: A run 2 vs A run 1 | 12 | 0.66 vs 0.65 (+0.01; 2 up, 0 down) | 0.42 vs 0.42 | 7.04 vs 7.04 (+0.00; 4 up, 6 down) | 2.0 vs 2.2 | 0.98x | 0.98x | 0.99x |
| C prose removed vs A | 24 | 0.54 vs 0.54 (-0.01; 4 up, 3 down) | 0.27 vs 0.29 | 7.07 vs 7.27 (-0.20; 6 up, 12 down) | 1.5 vs 1.4 | 0.93x | 0.91x | 0.98x |
| N prose and comments removed vs A | 8 | 0.75 vs 0.75 (+0.00; 1 up, 1 down) | 0.25 vs 0.25 | 7.38 vs 7.38 (+0.00; 3 up, 3 down) | 1.8 vs 2.4 | 1.01x | 1.14x | 1.09x |
| D concise guide, no other prose vs A | 12 | 0.65 vs 0.72 (-0.06; 0 up, 1 down) | 0.50 vs 0.58 | 7.58 vs 7.94 (-0.35; 2 up, 5 down) | 0.8 vs 1.0 | 1.44x | 1.36x | 1.01x |
| F pointer file vs A | 12 | 0.67 vs 0.72 (-0.04; 0 up, 1 down) | 0.58 vs 0.58 | 7.83 vs 7.94 (-0.10; 3 up, 6 down) | 0.8 vs 1.0 | 1.08x | 1.00x | 1.01x |
| W OpenSpec workflow vs A | 16 | 0.52 vs 0.50 (+0.02; 3 up, 1 down) | 0.31 vs 0.31 | 6.94 vs 6.91 (+0.03; 7 up, 6 down) | 1.8 vs 1.6 | 1.71x | 2.10x | 2.25x |
| P proposal provided vs A | 2 | 0.18 vs 0.07 (+0.11; 2 up, 0 down) | 0.00 vs 0.00 | 7.00 vs 6.75 (+0.25; 1 up, 0 down) | 0.0 vs 0.0 | 1.00x | 0.89x | 0.86x |
| N vs C (comments only) | 8 | 0.75 vs 0.79 (-0.03; 1 up, 2 down) | 0.25 vs 0.31 | 7.38 vs 7.19 (+0.19; 6 up, 1 down) | 1.8 vs 2.9 | 1.02x | 1.14x | 1.07x |
| D vs C (guide only) | 12 | 0.65 vs 0.65 (+0.00; 0 up, 0 down) | 0.50 vs 0.50 | 7.58 vs 7.54 (+0.04; 4 up, 4 down) | 0.8 vs 0.8 | 1.48x | 1.51x | 1.02x |

### claude

| comparison | cells | hidden-test share | resolved | blind quality | tests broken | output tokens | tool calls | cost (Claude) |
|---|---|---|---|---|---|---|---|---|
| noise floor: A run 2 vs A run 1 | 6 | 0.64 vs 0.63 (+0.01; 1 up, 0 down) | 0.33 vs 0.33 | 6.58 vs 6.92 (-0.33; 2 up, 4 down) | 2.8 vs 3.0 | 0.98x | 0.88x | 0.99x |
| C prose removed vs A | 12 | 0.60 vs 0.57 (+0.03; 2 up, 2 down) | 0.29 vs 0.25 | 6.96 vs 7.17 (-0.21; 3 up, 6 down) | 1.7 vs 1.8 | 0.96x | 0.95x | 0.98x |
| N prose and comments removed vs A | 4 | 0.79 vs 0.80 (-0.01; 0 up, 1 down) | 0.25 vs 0.25 | 7.12 vs 7.06 (+0.06; 2 up, 2 down) | 3.2 vs 4.4 | 1.01x | 1.27x | 1.09x |
| D concise guide, no other prose vs A | 6 | 0.74 vs 0.74 (+0.00; 0 up, 0 down) | 0.50 vs 0.50 | 7.50 vs 7.83 (-0.33; 0 up, 2 down) | 0.7 vs 0.5 | 1.16x | 0.96x | 1.01x |
| F pointer file vs A | 6 | 0.65 vs 0.74 (-0.08; 0 up, 1 down) | 0.50 vs 0.50 | 7.67 vs 7.83 (-0.17; 1 up, 3 down) | 0.5 vs 0.5 | 1.05x | 0.93x | 1.01x |
| W OpenSpec workflow vs A | 8 | 0.50 vs 0.49 (+0.01; 1 up, 1 down) | 0.25 vs 0.25 | 6.81 vs 6.75 (+0.06; 4 up, 4 down) | 2.4 vs 2.2 | 2.05x | 2.51x | 2.25x |
| P proposal provided vs A | 1 | 0.18 vs 0.09 (+0.09; 1 up, 0 down) | 0.00 vs 0.00 | 7.00 vs 7.00 (+0.00; 0 up, 0 down) | 0.0 vs 0.0 | 0.87x | 0.70x | 0.86x |
| N vs C (comments only) | 4 | 0.79 vs 0.80 (-0.00; 1 up, 1 down) | 0.25 vs 0.38 | 7.12 vs 6.88 (+0.25; 3 up, 0 down) | 3.2 vs 4.0 | 1.07x | 1.29x | 1.07x |
| D vs C (guide only) | 6 | 0.74 vs 0.74 (+0.00; 0 up, 0 down) | 0.50 vs 0.50 | 7.50 vs 7.42 (+0.08; 3 up, 2 down) | 0.7 vs 0.6 | 1.09x | 1.03x | 1.02x |

### codex

| comparison | cells | hidden-test share | resolved | blind quality | tests broken | output tokens | tool calls | cost (Claude) |
|---|---|---|---|---|---|---|---|---|
| noise floor: A run 2 vs A run 1 | 6 | 0.68 vs 0.67 (+0.01; 1 up, 0 down) | 0.50 vs 0.50 | 7.50 vs 7.17 (+0.33; 2 up, 2 down) | 1.2 vs 1.5 | 0.97x | 1.05x | - |
| C prose removed vs A | 12 | 0.48 vs 0.51 (-0.04; 2 up, 1 down) | 0.25 vs 0.33 | 7.19 vs 7.38 (-0.19; 3 up, 6 down) | 1.2 vs 1.0 | 0.90x | 0.89x | - |
| N prose and comments removed vs A | 4 | 0.71 vs 0.70 (+0.01; 1 up, 0 down) | 0.25 vs 0.25 | 7.62 vs 7.69 (-0.06; 1 up, 1 down) | 0.2 vs 0.5 | 1.00x | 1.03x | - |
| D concise guide, no other prose vs A | 6 | 0.57 vs 0.69 (-0.12; 0 up, 1 down) | 0.50 vs 0.67 | 7.67 vs 8.04 (-0.38; 2 up, 3 down) | 1.0 vs 1.5 | 1.84x | 1.66x | - |
| F pointer file vs A | 6 | 0.69 vs 0.69 (+0.00; 0 up, 0 down) | 0.67 vs 0.67 | 8.00 vs 8.04 (-0.04; 2 up, 3 down) | 1.0 vs 1.5 | 1.12x | 1.05x | - |
| W OpenSpec workflow vs A | 8 | 0.55 vs 0.51 (+0.04; 2 up, 0 down) | 0.38 vs 0.38 | 7.06 vs 7.06 (+0.00; 3 up, 2 down) | 1.1 vs 1.0 | 1.30x | 1.86x | - |
| P proposal provided vs A | 1 | 0.18 vs 0.04 (+0.14; 1 up, 0 down) | 0.00 vs 0.00 | 7.00 vs 6.50 (+0.50; 1 up, 0 down) | 0.0 vs 0.0 | 1.18x | 1.02x | - |
| N vs C (comments only) | 4 | 0.71 vs 0.78 (-0.06; 0 up, 1 down) | 0.25 vs 0.25 | 7.62 vs 7.50 (+0.12; 3 up, 1 down) | 0.2 vs 1.9 | 0.95x | 1.03x | - |
| D vs C (guide only) | 6 | 0.57 vs 0.57 (+0.00; 0 up, 0 down) | 0.50 vs 0.50 | 7.67 vs 7.67 (+0.00; 1 up, 2 down) | 1.0 vs 1.0 | 2.15x | 1.91x | - |
