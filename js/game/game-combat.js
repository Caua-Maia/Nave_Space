/** Um acerto por alvo que perdeu vida. Pontuar, por si só, não aumenta a série. */
const GameCombat = (() => {
  const PULSE_DAMAGE = 4; // 16 unidades de projétil equivalem a 1 HP dos inimigos comuns.

  function hitEnemy(c, index, attack) {
    const en = c.getEnemies()[index];
    if (!en || en.hp <= 0) return;
    en.hp -= (attack.dmg || 16) / 16;
    c.registerComboHit();
    const pos = attack.pulse ? en : attack;
    c.burst(pos.x, pos.y, attack.pulse ? "#57e8fc" : "#ff4d9a", 5, 160);
    if (en.hp > 0) return AudioFx.impact();
    AudioFx.explode(2);
    c.addScore(en.score || 120, en.x, en.y, { enemy: true, shipId: attack.shipId });
    c.burst(en.x, en.y, "#c084fc", 16, 240);
    c.rumble(40, 0.2);
    if ((en.score || 0) >= 220 || en.type === "block" || en.type === "orbit") {
      c.bumpShake(6);
      c.bumpHitStop(c.HIT_STOP_BIG_MS);
    }
    c.releaseEnemyAt(index);
  }

  function hitBoss(c, index, attack) {
    const bosses = c.getBosses();
    const boss = bosses[index];
    if (!boss || boss.hp <= 0) return;
    boss.hp = Math.max(0, boss.hp - (attack.dmg || 16) / 16);
    c.registerComboHit();
    const pos = attack.pulse ? boss : attack;
    c.burst(pos.x, pos.y, boss.color, 8, 160);
    if (boss.hp > 0) return AudioFx.impact();
    AudioFx.explode(4);
    c.addScore(boss.score, boss.x, boss.y, { boss: true, shipId: attack.shipId, kind: boss.kind });
    c.dropHeal(boss.x, boss.y);
    c.burst(boss.x, boss.y, boss.color, 28, 280);
    c.rumble(200, 0.7);
    c.bumpShake(12);
    c.bumpHitStop(c.HIT_STOP_BOSS_MS);
    bosses.splice(index, 1);
    if (!bosses.length) c.restoreAddsAfterClassicBoss();
    if (c.getMode() === "story" && (Story.get(c.getStageId()).type === "boss" || c.getBossPhase())) c.completeStage();
  }

  function hitDrone(drones, index, attack, hooks) {
    const dr = drones[index];
    if (dr.spent || dr.hp <= 0) return;
    dr.hp -= megaBulletDamage(attack);
    hooks.registerComboHit();
    hooks.burst(dr.x, dr.y, dr.color, 5, 160);
    if (dr.hp <= 0) drones.splice(index, 1);
  }

  function blocked(mega) {
    if (mega.hullBlocksShot) return mega.hullBlocksShot();
    return mega.shieldActive || (mega.survivalMode && !SurvivalMega.coreOpen(mega));
  }

  function hitVital(mega, spot, pos, attack, hooks) {
    if (!vitalAcceptsHit(spot)) return;
    markVitalHit(spot);
    const dmg = megaBulletDamage(attack);
    applyVitalHp(spot, dmg);
    mega.noteAggro?.(attack.owner, dmg);
    hooks.registerComboHit?.();
    hooks.burst(pos.x, pos.y, "#ffcc00", 8, 200);
    AudioFx.impact();
    if (spot.hp > 0) return;
    if (mega.destroySubCore) return mega.destroySubCore(spot, pos, hooks, attack.shipId);
    spot.alive = false;
    hooks.burst(pos.x, pos.y, "#ff3366", 18, 260);
    AudioFx.explode(2);
    hooks.addScore(500, pos.x, pos.y, { vital: true, shipId: attack.shipId });
  }

  function hitCore(mega, attack, hooks) {
    const dmg = megaBulletDamage(attack);
    mega.coreHp = Math.max(0, mega.coreHp - dmg);
    if ("hpCurrent" in mega) mega.hpCurrent = mega.coreHp;
    mega.noteAggro?.(attack.owner, dmg);
    hooks.registerComboHit?.();
    const pos = attack.pulse ? mega : attack;
    hooks.burst(pos.x, pos.y, "#ff0055", 6, 200);
    AudioFx.impact();
    if (!mega.coreHp) hooks.onCoreDown();
    else mega.maybeEnterDesperation?.();
  }

  function megaBullet(mega, shot, hooks) {
    if (!mega.alive || !shot?.fromPlayer || shot.ghost) return false;
    const spots = mega.weakSpots || [];
    for (let i = spots.length - 1; i >= 0; i--) {
      const spot = spots[i];
      if (!spot.alive) continue;
      const pos = mega.getWeakSpotWorldPos(spot);
      const r = mega.vitalHitRadius?.(spot) ?? (spot.r || 18) + 16;
      if (!circleHitsBullet(shot, pos.x, pos.y, r)) continue;
      hitVital(mega, spot, pos, shot, hooks);
      return true;
    }
    const reach = shot.r + (mega.bulletHullRadius?.() ?? mega.r);
    if (dist2(shot, mega) >= reach * reach) return false;
    if (blocked(mega)) {
      hooks.burst(shot.x, shot.y, "#00f0ff", 5, 220);
      AudioFx.shieldDeflect();
    } else hitCore(mega, shot, hooks);
    return true;
  }

  function pulse(c, ship, radius, hooks) {
    const attack = { pulse: true, dmg: PULSE_DAMAGE, shipId: ship.shipId, owner: ship };
    const inRange = (pos, r) => dist2(ship, pos) <= (radius + r) ** 2;
    const enemies = c.getEnemies();
    for (let i = enemies.length - 1; i >= 0; i--) {
      if (inRange(enemies[i], hitRadius(enemies[i]))) hitEnemy(c, i, attack);
    }
    const bosses = c.getBosses();
    for (let i = bosses.length - 1; i >= 0; i--) {
      if (inRange(bosses[i], hitRadius(bosses[i]))) hitBoss(c, i, attack);
    }
    const mega = c.getMegaBoss();
    if (!mega?.alive || c.getBossState() !== "FIGHT") return;
    const drones = c.getBossDrones();
    for (let i = drones.length - 1; i >= 0; i--) {
      if (inRange(drones[i], drones[i].r)) hitDrone(drones, i, attack, hooks);
    }
    // Destruir a última parte não pode furar o escudo no mesmo pulso.
    const open = !blocked(mega);
    for (const spot of mega.weakSpots || []) {
      if (!spot.alive) continue;
      const pos = mega.getWeakSpotWorldPos(spot);
      if (inRange(pos, spot.r || 18)) hitVital(mega, spot, pos, attack, hooks);
    }
    if (open && inRange(mega, mega.bulletHullRadius?.() ?? mega.r)) hitCore(mega, attack, hooks);
  }

  return { hitEnemy, hitBoss, hitDrone, megaBullet, pulse };
})();
