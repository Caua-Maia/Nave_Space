/** Melhorias de Sobrevivência. Tudo pertence ao Player da partida atual. */
const RunUpgrades = (() => {
  const catalog = [
    { id: "rate", name: "Gatilho rápido", kind: "Arma", rarity: "Comum", pair: "fork",
      effect: "Reduz o intervalo entre disparos.", value: (n, s) => Math.round(s.fireRateMs * (1 - 0.12 * n)) + " ms" },
    { id: "fork", name: "Tiro em leque", kind: "Projéteis", rarity: "Rara", pair: "crit",
      effect: "A cada 3 disparos, lança tiros laterais com metade do dano.", value: n => 2 * n + " laterais" },
    { id: "speed", name: "Propulsão", kind: "Movimento", rarity: "Comum", pair: "pulse",
      effect: "Aumenta a velocidade máxima e a aceleração.", value: (n, s) => Math.round(s.speed * (1 + n * 0.12)) + " px/s" },
    { id: "shield", name: "Barreira", kind: "Escudo", rarity: "Rara", pair: "risk",
      effect: "Ganha proteção ao escolher e no começo de cada onda.", value: n => (2.5 * n) + " s" },
    { id: "drone", name: "Ala de escolta", kind: "Drone", rarity: "Épica", pair: "rate",
      effect: "Cada drone dispara à frente com você, a cada 3 disparos.", value: n => n + " em órbita" },
    { id: "pulse", name: "Onda de choque", kind: "Área", rarity: "Comum", pair: "titan",
      effect: "Amplia a área de dano e de limpeza de tiros. Reduz a recarga.", value: n => pulseRadius(n) + " px · " + pulseGap(n) + " s" },
    { id: "crit", name: "Precisão", kind: "Combo", rarity: "Rara", pair: "rate",
      effect: "Com 3 ou mais acertos em série, cada quarto disparo é crítico.", value: n => "×" + (1 + n * 0.5) + " dano" },
    { id: "risk", name: "Sobrecarga", kind: "Risco", rarity: "Épica", pair: "repair",
      effect: "Troca blindagem máxima por dano nos tiros da nave.", value: (n, s) => Math.round(s.hp * (1 - n * 0.15)) + " HP · +" + n * 25 + "%" },
    { id: "repair", name: "Autorreparo", kind: "Suporte", rarity: "Comum", pair: "shield",
      effect: "Restaura o casco ao escolher e no começo de cada onda.", value: n => "+" + n * 10 + " HP" },
    { id: "titan", name: "Anel do Titan", kind: "Megaboss", rarity: "Épica", pair: "pulse",
      effect: "O pulso também dispara um anel de projéteis em volta da nave.", value: n => n * 10 + " tiros" },
  ];
  const byId = Object.fromEntries(catalog.map((u) => [u.id, u]));
  const weights = { Comum: 5, Rara: 3, Épica: 2 };
  const pulseRadius = level => 120 + level * 45;
  const pulseGap = level => 9 - level * 2;

  function start(ship) {
    ship.build = {
      levels: Object.fromEntries(catalog.map(u => [u.id, 0])),
      moved: false, pulses: 0, bestCombo: 0, kills: 0, bosses: 0,
      choices: [], rerolls: 2, shots: 0, pulseLeft: 0, angle: 0, nextWave: 2,
    };
  }

  function offer(build, reroll = false) {
    if (reroll && (!build.rerolls || !build.choices.length)) return false;
    const pool = catalog.filter(u => build.levels[u.id] < 2 && (!reroll || !build.choices.includes(u)));
    if (!pool.length || (reroll && pool.length < 3)) return false;
    if (reroll) build.rerolls--;
    build.choices = [];
    while (pool.length && build.choices.length < 3) {
      let ticket = Math.random() * pool.reduce((sum, u) => sum + weights[u.rarity], 0);
      const index = pool.findIndex(u => (ticket -= weights[u.rarity]) < 0);
      build.choices.push(pool.splice(index, 1)[0]);
    }
    return true;
  }

  function replenish(ship, id) {
    const levels = ship.build.levels;
    if ((!id || id === "repair") && levels.repair) ship.heal(10 * levels.repair);
    if ((!id || id === "shield") && levels.shield && ship.shield < 2.5 * levels.shield) {
      ship.shieldMax = ship.shield = 2.5 * levels.shield;
    }
  }

  function onWave(ship, wave) {
    const b = ship.build;
    replenish(ship);
    if (wave < b.nextWave) return false;
    b.nextWave = wave === 2 ? 5 : wave + 4;
    return offer(b);
  }

  function choose(ship, index) {
    const b = ship.build;
    const chosen = b.choices[index];
    if (!b.choices.length || (!chosen && index !== -1)) return false;
    b.choices = [];
    if (!chosen) return true;
    const spec = shipById(ship.shipId);
    const n = ++b.levels[chosen.id];
    if (chosen.id === "speed") {
      ship.maxSpeed = spec.speed * (1 + n * 0.12);
      ship.acc = spec.acc * (1 + n * 0.12);
    }
    if (chosen.id === "risk") {
      ship.maxHp = Math.round(spec.hp * (1 - 0.15 * n));
      ship.hp = Math.min(ship.hp, ship.maxHp);
      ship.bulletDmg = spec.bulletDmg * (1 + n * 0.25);
    }
    if (chosen.id === "pulse") b.pulseLeft = Math.min(b.pulseLeft, pulseGap(n));
    replenish(ship, chosen.id);
    return true;
  }

  function summary(build) {
    return catalog.filter(u => build.levels[u.id]).map(u => u.name + " " + build.levels[u.id]).join(" · ");
  }

  function render(ship, wave) {
    const b = ship.build;
    const spec = shipById(ship.shipId);
    document.getElementById("upgrade-wave").textContent = "ONDA " + wave + " · JOGO PAUSADO";
    document.getElementById("upgrade-cards").innerHTML = b.choices.map((u, index) => {
      const n = b.levels[u.id];
      const pair = byId[u.pair];
      return `<button type="button" class="upgrade-card" data-upgrade="${index}" data-rarity="${u.rarity}">
        <span class="upgrade-kind">${index + 1} / ${u.kind} · ${u.rarity}</span>
        <strong>${u.name}</strong>
        <span class="upgrade-effect">${u.effect}</span>
        <span class="upgrade-value">${u.value(n, spec).replace(".", ",")} → ${u.value(n + 1, spec).replace(".", ",")}</span>
        <span class="upgrade-pair">${b.levels[pair.id] ? "✓ Combina com" : "Sinergia com"} ${pair.name}</span>
      </button>`;
    }).join("");
    const reroll = document.getElementById("btn-reroll");
    reroll.textContent = `TROCAR OPÇÕES (${b.rerolls})`;
    reroll.disabled = b.rerolls === 0 || catalog.filter(u => b.levels[u.id] < 2).length < 6;
    document.getElementById("upgrade-current").textContent = summary(b);
  }

  function auxiliary(shotList, ship, x, y, aim, dmg, color) {
    const shot = spawnPooledBullet(shotList, x, y, aim, ship.bulletSpeed, true, color, dmg);
    shot.shipId = ship.shipId;
  }

  function onShot(ship, shots, critical) {
    const b = ship.build;
    const { drone, fork } = b.levels;
    if (b.shots % 3 !== 0) return;
    const damage = ship.bulletDmg * critical;
    for (let i = 1; i <= fork; i++) {
      const spread = 0.18 * i;
      auxiliary(shots, ship, ship.x, ship.y, ship.aim + spread, damage * 0.5, ship.color);
      auxiliary(shots, ship, ship.x, ship.y, ship.aim - spread, damage * 0.5, ship.color);
    }
    for (let i = 0; i < drone; i++) {
      const a = b.angle + Math.PI * i;
      auxiliary(shots, ship, ship.x + 37 * Math.cos(a), ship.y + 37 * Math.sin(a), ship.aim, damage, "#83ffd1");
    }
  }

  function tick(ship, dt, pressed, bullets, rings, onPulse) {
    const b = ship.build;
    b.angle = (b.angle + dt * 2.4) % TAU;
    b.pulseLeft = Math.max(0, b.pulseLeft - dt);
    if (!pressed || b.pulseLeft > 0) return;
    b.pulses++;
    b.pulseLeft = pulseGap(b.levels.pulse);
    const radius = pulseRadius(b.levels.pulse);
    rings.push(new BlastRing(ship.x, ship.y, radius, "#57e8fc", 0.32));
    for (const shot of bullets) {
      if (!shot.fromPlayer && dist2(shot, ship) <= radius * radius) shot.life = 0;
    }
    onPulse?.(ship, radius);
    const count = b.levels.titan * 10;
    for (let i = 0; i < count; i++) {
      auxiliary(bullets, ship, ship.x, ship.y, ship.aim + TAU * i / count, 16, "#83ffd1");
    }
    AudioFx.shieldHit();
  }

  function drawDrones(ctx, ship) {
    const b = ship.build;
    if (!b.levels.drone) return;
    ctx.save();
    ctx.fillStyle = "#83ffd1";
    for (let i = 0; i < b.levels.drone; i++) {
      const a = b.angle + Math.PI * i;
      ctx.fillRect(ship.x + 37 * Math.cos(a) - 3, ship.y + 37 * Math.sin(a) - 3, 6, 6);
    }
    ctx.restore();
  }

  return { start, onWave, offer, choose, render, summary, tick, onShot, drawDrones };
})();
