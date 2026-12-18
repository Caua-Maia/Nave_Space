const GameCollide = (() => {
  function run() {
    const c = GameBridge.k;
    const bullets = c.getBullets();
    const rocks = c.getRocks();
    const enemies = c.getEnemies();
    const bosses = c.getBosses();
    const powers = c.getPowers();
    const player = c.getPlayer();
    const remote = c.getRemote();
    const megaBoss = c.getMegaBoss();
    const bossState = c.getBossState();
    const bossDrones = c.getBossDrones();
    const { rockMax } = c.caps();
    let contacts = 0;
    const bodyShips = c.linkHost() && remote ? [player, remote] : [player];

    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      if (b.ghost || b.life <= 0) continue;
      if (!b.fromPlayer) {
        for (let s = 0; s < bodyShips.length; s++) {
          const ship = bodyShips[s];
          if (circleHitsShip(b.x, b.y, b.r, ship)) {
            contacts++;
            c.strike(ship, b.dmg || 16, b.source || "Disparo inimigo");
            c.cutBullet(i);
            break;
          }
        }
        continue;
      }
      let hit = false;
      for (let r = rocks.length - 1; r >= 0; r--) {
        const rock = rocks[r];
        if (circleHitsBullet(b, rock.x, rock.y, hitRadius(rock))) {
          if (b.piercedRocks && b.piercedRocks.includes(rock)) continue;
          contacts++;
          const bd = b.dmg || 16;
          rock.hp = Math.max(0, rock.hp - bd / 16);
          if (rock.hp > 0) AudioFx.impact();
          c.burst(b.x, b.y, "#ffb347", 6, 140);
          if (rock.hp <= 0) {
            AudioFx.explode(rock.size);
            c.addScore(40 * rock.size, rock.x, rock.y, { shipId: b.shipId, starter: rock.starter });
            const bits = rock.split();
            rocks.splice(r, 1);
            if (rocks.length + bits.length <= rockMax + 2) rocks.push(...bits);
            c.burst(rock.x, rock.y, "#ffb347", 14 + rock.size * 4, 200);
            const chainRock = b.shipId === "lanca" && b.lancaFromShip && !b.lancaDuplicated;
            if (chainRock) {
              c.lancaDuplicateOnHit(b, null);
              hit = true;
              break;
            }
            c.cutBullet(i);
            hit = true;
            break;
          }
          if (b.pierce > 0) {
            (b.piercedRocks ||= []).push(rock);
            b.pierce -= 1;
            continue;
          }
          c.cutBullet(i);
          hit = true;
          break;
        }
      }
      if (hit) continue;
      for (let e = enemies.length - 1; e >= 0; e--) {
        const en = enemies[e];
        if (circleHitsBullet(b, en.x, en.y, hitRadius(en))) {
          if (b.lancaIgnoreT > 0 && b.lancaIgnoreNid === en.nid) continue;
          contacts++;
          const chainNow = b.shipId === "lanca" && b.lancaFromShip && !b.lancaDuplicated;
          GameCombat.hitEnemy(c, e, b);
          if (chainNow) {
            c.lancaDuplicateOnHit(b, en);
            hit = true;
            break;
          }
          c.cutBullet(i);
          hit = true;
          break;
        }
      }
      if (hit) continue;
      if (c.megaBossPlayerBulletHit(i, b)) {
        contacts++;
        continue;
      }
      for (let k = bosses.length - 1; k >= 0; k--) {
        const boss = bosses[k];
        if (circleHitsBullet(b, boss.x, boss.y, hitRadius(boss))) {
          contacts++;
          GameCombat.hitBoss(c, k, b);
          c.cutBullet(i);
          break;
        }
      }
    }

    function contact(ship, obstacle, radius, amount, source) {
      if (!circleHitsShip(obstacle.x, obstacle.y, radius, ship)) return;
      contacts++;
      c.strike(ship, amount, source);
    }
    for (const rock of rocks) {
      for (const ship of bodyShips) contact(ship, rock, hitRadius(rock) * 0.85, 16, "Asteroide");
    }
    if (!c.emillyLove()) {
      for (const en of enemies) {
        for (const ship of bodyShips) contact(ship, en, hitRadius(en), 14, "Colisão com nave inimiga");
      }
    }
    for (const boss of bosses) {
      for (const ship of bodyShips) contact(ship, boss, hitRadius(boss) * 0.8, 20, boss.name);
    }
    if (megaBoss && megaBoss.alive !== false && bossState === "FIGHT" && (!megaBoss.hazardsArmed || megaBoss.hazardsArmed())) {
      for (const ship of bodyShips) contact(ship, megaBoss, megaBodyRadius(megaBoss), 22, megaBoss.name);
    }
    let armedTouched = false;
    for (let di = bossDrones.length - 1; di >= 0; di--) {
      const dr = bossDrones[di];
      let hitDrone = false;
      for (let si = 0; si < bodyShips.length && !hitDrone; si++) {
        const ship = bodyShips[si];
        if (circleHitsShip(dr.x, dr.y, hitRadius(dr), ship)) {
          contacts++;
          if (dr.kind === "kamikaze" && dr.isArming()) {
            // Encostar durante o aviso detona a explosão em área (mesmo raio e dano para todas as naves).
            dr.detonateNow();
            armedTouched = true;
          } else if (dr.kind === "kamikaze") {
            c.strike(ship, KAMIKAZE_BLAST_DMG, "Drone kamikaze");
            c.burst(dr.x, dr.y, "#ff3355", 14, 240);
            bossDrones.splice(di, 1);
            AudioFx.explode(2);
          } else {
            c.strike(ship, 8, "Drone reparador");
          }
          hitDrone = true;
        }
      }
    }
    if (armedTouched) c.resolveSpentDrones();
    for (let i = powers.length - 1; i >= 0; i--) {
      const p = powers[i];
      let took = false;
      if (player.hp > 0 && circleHitsShip(p.x, p.y, hitRadius(p), player)) {
        c.grantPower(player, p);
        took = true;
        if (p.type === "heal") AudioFx.heal();
        else AudioFx.power();
      }
      if (c.linkHost() && remote && remote.hp > 0 && circleHitsShip(p.x, p.y, hitRadius(p), remote)) {
        c.grantPower(remote, p);
        took = true;
      }
      if (took) {
        contacts++;
        powers.splice(i, 1);
      }
    }
    return contacts;
  }

  return { run };
})();
