/**
 * Mega boss ÓRBITA — anel octogonal fixo; zona interna radioativa; nós nos vértices.
 */
class OrbitaMega {
  constructor(x, y, opts) {
    opts = opts || {};
    this.kindFlag = "mega";
    this.kind = "mega";
    this.survivalMode = !!opts.survivalMode;
    this.profileId = "orbita";
    this.name = "ÓRBITA";
    this.tier = "boss";
    this.x = x;
    this.y = y;
    this.introStartY = -80;
    this.targetAnchorY = null;
    this.ringSpin = 0;
    this.startRadius = 0;
    this.ringRadius = 0;
    this.r = 36;
    this.vitalHitPad = 5;
    this.coreHp = 500;
    this.maxCoreHp = 500;
    this.shieldActive = true;
    this.alive = true;
    this.score = 9600;
    this.t = 0;
    this.fightT = 0;
    this.armingTime = 1.5;
    this.pulseAngle = 0;
    this.weakSpots = [];
    for (let i = 0; i < 8; i++) {
      const baseAngle = (i / 8) * TAU - Math.PI / 2;
      this.weakSpots.push({
        id: `n${i}`,
        sector: i,
        baseAngle,
        offsetX: 0,
        offsetY: 0,
        r: 19,
        hp: 90,
        maxHp: 90,
        alive: true,
        shootTimer: 0.9 + i * 0.12,
        telegraph: 0,
        burstLeft: 0,
      });
    }
    this.patternScale = 1;
    this.telegraphScale = 1;
    this.survivalPhase = 1;
    this.introLerp = 0;
    this.palette = { stroke: "#ff4d9a", fill: "#140a12", vital: "#ff4d9a" };
    this._pace = 1;
    this.damageScale = 1;
    this.wallThickness = 24;
    this.salvoTimer = 5.5;
    this.spiralTimer = 9;
  }

  initArena(w, h) {
    const base = Math.min(w, h);
    this.arenaW = w;
    this.arenaH = h;
    const dpr = typeof window !== "undefined" ? window.GameDpr || 1 : 1;
    // Reserva espaço para o placar e mantém o anel ao alcance do salvo (328 px).
    // O Bastião pode sair do centro antes de a radiação armar e atacar de fora.
    const belowHud = Math.max(base * 0.27, h * 0.48 - 110 * dpr);
    this.startRadius = Math.min(base * 0.38, belowHud, 290);
    this.ringRadius = this.startRadius;
    this.x = w * 0.5;
    this.y = h * 0.48;
  }

  orientRad() {
    return this.ringSpin;
  }

  bulletHullRadius() {
    return this.shieldActive ? 26 : 34;
  }

  vitalHitRadius(spot) {
    return (spot.r || 19) + (this.vitalHitPad || 10);
  }

  getWeakSpotWorldPos(spot) {
    const a = spot.baseAngle + this.ringSpin * 0.35;
    return {
      x: this.x + Math.cos(a) * this.ringRadius,
      y: this.y + Math.sin(a) * this.ringRadius,
    };
  }

  aliveSectors() {
    let n = 0;
    this.weakSpots.forEach((s) => {
      if (s.alive) n += 1;
    });
    return n;
  }

  ringBorderAt(worldAngle, radius) {
    const a = worldAngle - this.ringSpin * 0.35;
    const sector = Math.PI / 4;
    let u = ((a % TAU) + TAU) % TAU;
    let s = u % sector;
    if (s > sector / 2) s = sector - s;
    const local = s - sector / 2;
    const cosEdge = Math.cos(Math.PI / 8);
    const denom = Math.max(0.22, Math.cos(local));
    return (radius * cosEdge) / denom;
  }

  /** Dentro do preenchimento rosa (field radioativo). */
  isInsideRadiation(px, py, shipR) {
    if (!this.ringRadius || this.ringRadius < 40) return false;
    const dx = px - this.x;
    const dy = py - this.y;
    const dist = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const border = this.ringBorderAt(ang, this.ringRadius);
    return dist <= border - (shipR || 14) * 0.35;
  }

  hitsRingWall(px, py, shipR) {
    if (!this.ringRadius || this.ringRadius < 56) return false;
    const dx = px - this.x;
    const dy = py - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 8) return false;
    const ang = Math.atan2(dy, dx);
    const border = this.ringBorderAt(ang, this.ringRadius);
    const half = (this.wallThickness || 24) * 0.5 + (shipR || 14) * 0.65;
    return Math.abs(dist - border) <= half;
  }

  radiationDps(ship, dist) {
    const ph = this.survivalPhase || 1;
    const touch =
      typeof document !== "undefined" && document.body && document.body.classList.contains("touch-play");
    let dps = 14 + ph * 5;
    if (touch) dps *= 0.82;
    const R = Math.max(this.ringRadius, 80);
    const depth = 1 - Math.min(1, dist / (R * 0.92));
    return dps * (0.55 + depth * 0.75);
  }

  syncShieldFromWeakSpots() {
    if (!this.shieldActive) return;
    const anyAlive = this.weakSpots.some((s) => s.alive);
    if (!anyAlive) {
      if (this.survivalMode && typeof SurvivalMega !== "undefined") SurvivalMega.onAllVitalsDown(this);
      else this.shieldActive = false;
      AudioFx.explode(4);
    }
  }

  onSurvivalPhaseRespawn(phaseNum) {
    this.salvoTimer = Math.max(2.5, 5 - phaseNum * 0.8);
    this.spiralTimer = 9;
    this.weakSpots.forEach((s) => {
      s.shootTimer = 0.9 + s.sector * 0.12;
      s.telegraph = s.burstLeft = 0;
      s.aim = null;
    });
  }

  updateIntro(dt, w, h) {
    if (!this.alive) return;
    this.initArena(w, h);
    if (this.targetAnchorY == null) this.targetAnchorY = h * 0.48;
    this.introLerp = Math.min(1, this.introLerp + dt / 3);
    const fromR = this.startRadius * 1.35;
    this.ringRadius = fromR + (this.startRadius - fromR) * this.introLerp;
    this.y = this.introStartY + (this.targetAnchorY - this.introStartY) * this.introLerp;
    this.x = w * 0.5;
    this.ringSpin += dt * 0.12;
    this.t += dt;
    this.pulseAngle += dt * 2;
  }

  updateFight(dt, w, h, player, bullets) {
    if (!this.alive) return;
    this.damageScale = player && player.maxHp ? Math.sqrt(player.maxHp / 100) : 1;
    if (this.arenaW !== w || this.arenaH !== h) this.initArena(w, h);
    this.ringRadius = this.startRadius;
    this.t += dt;
    this.pulseAngle += dt * 2.2;
    this.ringSpin += dt * (0.12 + this.survivalPhase * 0.05);
    this.fightT += dt;
    this.x = w * 0.5;
    this.y = h * 0.48;
    this.syncShieldFromWeakSpots();
    const pace = Math.min(this.patternScale || 1, 0.78);
    this._pace = pace;
    const alive = this.aliveSectors();

    this.salvoTimer -= dt;
    const fin = this.survivalMode && typeof SurvivalMega !== "undefined" && SurvivalMega.isFinalOpen();
    if (this.salvoWarn > 0) {
      this.salvoWarn -= dt;
      if (this.salvoWarn <= 0) {
        this.salvoWarn = 0;
        this.fireCenterSalvo(bullets, player);
        this.salvoAngles = this.salvoAim = null;
      }
    } else if (this.salvoTimer <= 0 && (alive > 0 || fin)) {
      this.salvoTimer = (fin ? 3.2 : 5.8 + Math.random() * 1.4) / pace;
      const tot = 17;
      this.salvoG1 = (Math.random() * tot) | 0;
      this.salvoSpin = this.ringSpin * 0.4;
      this.salvoWarn = 0.7 * this.telegraphScale;
      this.salvoAim = bossLeadAngle(this.x, this.y, player, 212 * pace, 1.1);
      this.salvoAngles = [];
      for (let i = 0; i < tot; i++) {
        if (i === this.salvoG1 || i === (this.salvoG1 + 2) % tot || i === (this.salvoG1 + 11) % tot) continue;
        this.salvoAngles.push((i / tot) * TAU + this.salvoSpin);
      }
    }
    this.spiralTimer -= dt;
    if (this.spiralTimer <= 0 && alive >= 3) {
      this.spiralTimer = (8.5 + Math.random() * 2) / pace;
      this.fireNodeCrossfire(bullets, player);
    }

    for (const spot of this.weakSpots) {
      if (!spot.alive) continue;
      if (spot.burstLeft > 0) {
        spot.burstLeft -= dt;
        if (spot.burstLeft <= 0) this.fireNodePattern(spot, bullets, player, true);
        continue;
      }
      spot.shootTimer -= dt;
      if (spot.telegraph > 0) {
        spot.telegraph -= dt;
        if (spot.telegraph <= 0) {
          this.fireNodePattern(spot, bullets, player, false);
          if (this.survivalPhase >= 2 && Math.random() < 0.3) {
            spot.burstLeft = 0.35 * this.telegraphScale / pace;
            this.aimNode(spot, player, true);
          }
        }
        continue;
      }
      if (spot.shootTimer <= 0) {
        spot.telegraph = 0.72 * this.telegraphScale;
        this.aimNode(spot, player, false);
        const base = this.survivalPhase >= 3 ? 2.2 : 2.6;
        spot.shootTimer = (base + Math.random() * 0.7) / pace;
      }
    }
  }

  shoot(bullets, x, y, angle, speed, color, damage) {
    spawnPooledBullet(bullets, x, y, angle, speed, false, color, damage * this.damageScale);
  }

  fireCenterSalvo(bullets, player) {
    const total = 17;
    const g1 = this.salvoG1 != null ? this.salvoG1 : (Math.random() * total) | 0;
    const g2 = (g1 + 2) % total;
    const g3 = (g1 + 11) % total;
    const pace = this._pace || 1;
    for (let i = 0; i < total; i++) {
      if (i === g1 || i === g2 || i === g3) continue;
      const a = (i / total) * TAU + (this.salvoSpin != null ? this.salvoSpin : this.ringSpin * 0.4);
      this.shoot(bullets, this.x, this.y, a, 175 * pace, "#ff66bb", 15);
    }
    if (player && player.hp > 0) {
      const spd = 212 * pace;
      const aim = this.salvoAim ?? bossLeadAngle(this.x, this.y, player, spd, 1.1);
      for (let k = -1; k <= 1; k++) {
        this.shoot(bullets, this.x, this.y, aim + k * 0.14, spd, "#ffb347", 14);
      }
    }
    AudioFx.bossShootRing();
  }

  fireNodeCrossfire(bullets, player) {
    let fired = 0;
    for (const spot of this.weakSpots) {
      if (!spot.alive) continue;
      const pos = this.getWeakSpotWorldPos(spot);
      const spd = 218 * (this._pace || 1);
      const toP = bossLeadAngle(pos.x, pos.y, player, spd, 1.05);
      const along = spot.baseAngle + this.ringSpin * 0.35;
      this.shoot(bullets, pos.x, pos.y, toP, spd, "#ff4d9a", 14);
      this.shoot(bullets, pos.x, pos.y, along + Math.PI / 2, 165, "#ffb347", 12);
      if (++fired >= 4) break;
    }
    AudioFx.bossShootRing();
  }

  aimNode(spot, player, isFollowUp) {
    const pos = this.getWeakSpotWorldPos(spot);
    spot.speed = (isFollowUp ? 240 : 215) * this._pace;
    spot.aim = bossLeadAngle(pos.x, pos.y, player, spot.speed, isFollowUp ? 0.95 : 1.1);
    spot.count = isFollowUp ? 3 : this.survivalPhase + 2;
    spot.spread = this.survivalPhase >= 3 ? 0.32 : 0.22;
  }

  nodeAngle(spot, i) {
    return spot.aim + (i - (spot.count - 1) / 2) * spot.spread;
  }

  fireNodePattern(spot, bullets, player, isFollowUp) {
    if (spot.aim == null) this.aimNode(spot, player, isFollowUp);
    const pos = this.getWeakSpotWorldPos(spot);
    for (let i = 0; i < spot.count; i++) {
      this.shoot(bullets, pos.x, pos.y, this.nodeAngle(spot, i), spot.speed, isFollowUp ? "#ffb347" : "#ff4d9a", isFollowUp ? 15 : 14);
    }
    spot.aim = null;
    if (!isFollowUp) AudioFx.bossShootRing();
  }

  hazardsArmed() {
    return this.fightT >= this.armingTime;
  }

  applyHazards(dt, w, h, player, remote) {
    if (!this.alive || !this.hazardsArmed()) return;
    const ships = remote ? [player, remote] : [player];
    for (const ship of ships) {
      if (!ship || ship.hp <= 0) continue;
      const sr = ship.r || 14;
      const dx = ship.x - this.x;
      const dy = ship.y - this.y;
      const dist = Math.hypot(dx, dy) || 1;

      if (this.hitsRingWall(ship.x, ship.y, sr)) {
        ship._orbRadT = 0;
        megaBeamDamage(ship, 26 * dt, "Anel da Órbita");
        ship.x += (dx / dist) * 50 * dt;
        ship.y += (dy / dist) * 50 * dt;
        continue;
      }

      if (this.isInsideRadiation(ship.x, ship.y, sr)) {
        ship._orbRadT = (ship._orbRadT || 0) + dt;
        megaBeamDamage(ship, this.radiationDps(ship, dist) * Math.min(1, ship._orbRadT / 0.5) * dt, "Radiação da Órbita");
      } else ship._orbRadT = 0;
    }
  }

  drawNodeVital(ctx, spot) {
    const r = spot.r;
    if (spot.telegraph > 0 || spot.burstLeft > 0) {
      ctx.strokeStyle = spot.burstLeft > 0 ? "#fff" : "#ffb347";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < spot.count; i++) {
        const a = this.nodeAngle(spot, i);
        ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.lineTo(Math.cos(a) * 62, Math.sin(a) * 62);
      }
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.fillStyle = spot.hitIframes > 0 ? "#fff" : this.palette.vital;
    ctx.shadowBlur = 12;
    ctx.shadowColor = "#ff4d9a";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  traceOctagon(ctx, radius) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU - Math.PI / 2 + this.ringSpin * 0.35;
      const px = Math.cos(a) * radius;
      const py = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  draw(ctx, w, h) {
    if (!this.alive) return;
    if (this.ringRadius <= 0) this.initArena(w, h);

    ctx.save();
    ctx.translate(this.x, this.y);

    const armed = this.hazardsArmed();
    const pulse = armed ? 0.12 + Math.sin(this.pulseAngle) * 0.04 : 0.04;
    this.traceOctagon(ctx, this.ringRadius);
    ctx.fillStyle = `rgba(255, 40, 120, ${pulse})`;
    ctx.fill();
    ctx.lineWidth = this.wallThickness;
    ctx.strokeStyle = armed ? "rgba(255,51,102,0.30)" : "rgba(255,179,71,0.15)";
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = armed ? this.palette.stroke : "#ffb347";
    ctx.shadowBlur = this.shieldActive ? 8 : 14;
    ctx.shadowColor = "#ff4d9a";
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.beginPath();
    ctx.arc(0, 0, this.bulletHullRadius(), 0, TAU);
    ctx.fillStyle = this.shieldActive ? "#140a12" : "#ffb347";
    ctx.fill();
    ctx.strokeStyle = "rgba(77, 232, 255, 0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (this.salvoWarn > 0 && this.salvoAngles && this.salvoAngles.length) {
      const R = 175 * this._pace * 2.4;
      ctx.strokeStyle = "rgba(255, 179, 71, 0.75)";
      ctx.lineWidth = 2;
      for (const a of this.salvoAngles) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 26, Math.sin(a) * 26);
        ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      for (let k = -1; k <= 1; k++) {
        const a = this.salvoAim + k * 0.14;
        ctx.moveTo(Math.cos(a) * 26, Math.sin(a) * 26);
        ctx.lineTo(Math.cos(a) * R * 212 / 175, Math.sin(a) * R * 212 / 175);
      }
      ctx.stroke();
    }
    ctx.restore();

    for (const spot of this.weakSpots) {
      if (!spot.alive) continue;
      const pos = this.getWeakSpotWorldPos(spot);
      ctx.save();
      ctx.translate(pos.x, pos.y);
      this.drawNodeVital(ctx, spot);
      ctx.restore();
    }
  }
}
