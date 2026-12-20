import json
from pathlib import Path
import torch
from torch import nn

torch.manual_seed(561)
torch.set_num_threads(1)
ROOT = Path(__file__).resolve().parents[1]
SAMPLES = 120000
WIDTH = 16

def examples(task, count):
    a, b, c, d = torch.rand(4, count)
    if task == 'crossing':
        distance = torch.where(a < .08, 11., (a - .08) * (32 / .92))
        rival = torch.where(b < .2, distance, b * 32)
        speed = torch.where(c < .3, 0, c * 16)
        order = torch.sign(distance - rival)
        order[order == 0] = torch.sign(d[order == 0] - .5)
        x = [distance / 32, rival / 32, speed.square() / 256, order]
        target = (order > 0) & (distance >= 8) & (distance <= 11 + speed.square() / 8)
    elif task == 'parking':
        along, side, cosine = a * 48 - 16, b * 8, c * 2 - 1
        speed = torch.where(d < .3, 0, d * 16)
        x = [along / 32, side / 8, cosine, speed.square() / 256]
        target = (along >= -2) & (along <= 7 + speed.square() / 8) & (side <= 2.6) & (cosine >= .6)
    elif task == 'overtake':
        wait, separation, junction, speed = a * 24, b * 40, c * 40, d * 1.2
        x = [a, b, c, d]
        isolated = (wait >= 10) & (separation >= 20) & (junction >= 16)
        impatient = (wait >= 21) & (separation >= 5) & (junction >= 6)
        target = (isolated | impatient) & (speed <= .45)
    else:
        wait, speed, offset, dynamic = a * 8, b * 4, c * 4, (d > .5).float()
        x = [a, b, c, dynamic]
        target = (wait > 2) & (speed < 1.5) & ((dynamic == 0) | (offset > 2.1))
    return torch.stack(x, dim=1), target.float()

def fit(task):
    x, y = examples(task, SAMPLES)
    net = nn.Sequential(nn.Linear(4, WIDTH), nn.ReLU(), nn.Linear(WIDTH, WIDTH), nn.ReLU(), nn.Linear(WIDTH, 1))
    adam = torch.optim.Adam(net.parameters(), lr=.015)
    for step in range(4200):
        if step in (3000, 3900):
            adam.param_groups[0]['lr'] *= .2
        batch = torch.randint(0, len(x), (512,))
        loss = nn.functional.binary_cross_entropy_with_logits(net(x[batch]).flatten(), y[batch])
        adam.zero_grad()
        loss.backward()
        adam.step()
    test, label = examples(task, 30000)
    prediction = net(test).flatten() > 0
    print(task, 'validation errors', int((prediction != label).sum()), 'of', len(test), flush=True)
    return [round(float(v), 7) for layer in net if isinstance(layer, nn.Linear)
            for row, bias in zip(layer.weight.detach(), layer.bias.detach()) for v in [*row, bias]]

lines = ['export const TRAFFIC_WEIGHTS = {']
for name in ['crossing', 'parking', 'overtake', 'restart']:
    lines.append(f'  {name}: new Float32Array({json.dumps(fit(name))}),')
lines.append('} as const;')
(ROOT / 'sim/world/traffic-weights.ts').write_text('\n'.join(lines) + '\n')
