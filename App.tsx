/**
 * SnowballRollGame.tsx
 * A single-file React Native game where players roll a snowball down an endless
 * snowy slope. Drag left/right to steer; the snowball grows as it rolls over
 * snow, making it harder to maneuver but worth more points. Dodge pine trees,
 * rocks, and snowmen—hitting obstacles shrinks the ball and costs lives. Collect
 * snowflakes for bonus points. The bigger the ball, the more it plows through
 * small obstacles but the slower it turns. Apple Arcade-style winter visuals
 * with snow particles and a parallax mountain background.
 */

import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ViewStyle,
  TextStyle,
  SafeAreaView,
  Platform,
} from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

// ============================================================
// Constants
// ============================================================

const PRIMARY_COLOR = '#74B9FF';
const ACCENT_COLOR = '#DFE6E9';
const BACKGROUND_DARK = '#1A2A3A';

type GamePhase = 'start' | 'playing' | 'over';

interface GameMessage {
  type: 'GAME_OVER' | 'SCORE_UPDATE' | 'LEVEL_UP' | 'BEST_UPDATE' | 'LIFE_UPDATE';
  score?: number;
  best?: number;
  level?: number;
  lives?: number;
}

// ============================================================
// HTML Template (Canvas Engine)
// ============================================================

const getGameHTML = (bestScore: number): string => `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: #1A2A3A;
    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif;
    user-select: none; -webkit-user-select: none;
    touch-action: none;
  }
  #gameCanvas { display: block; width: 100vw; height: 100vh; }
</style>
</head>
<body>
<canvas id="gameCanvas"></canvas>
<script>
(function(){
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  let W=0, H=0, DPR=1;

  function resize(){
    DPR = Math.max(1, window.devicePixelRatio||1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.floor(W*DPR); canvas.height = Math.floor(H*DPR);
    canvas.style.width = W+'px'; canvas.style.height = H+'px';
    ctx.setTransform(DPR,0,0,DPR,0,0);
  }
  resize();
  window.addEventListener('resize', resize);

  const STATE = { START:0, PLAYING:1, OVER:2 };
  let gameState = STATE.START;
  let score = 0, best = ${bestScore}, level = 1;
  let lives = 3;
  let combo = 0, comboTimer = 0;
  let rafId = null, lastFrame = 0;
  let shakeTime = 0, shakeIntensity = 0;
  let distance = 0;
  let scrollSpeed = 4;

  // Snowball
  const ball = {
    x: 0, y: 0, targetX: 0, r: 18, minR: 18, maxR: 50,
    rotation: 0, trail: [], pulse: 0, alive: true,
  };

  let obstacles = [];
  let snowflakes = [];
  let snowPatches = []; // snow on ground that grows the ball
  let particles = [];
  let snowParticles = [];
  let floatTexts = [];

  function initSnow(){
    snowParticles = [];
    for(let i=0;i<40;i++){
      snowParticles.push({
        x:Math.random()*W, y:Math.random()*H,
        r:Math.random()*2+0.5, vx:(Math.random()-0.5)*0.5, vy:1+Math.random()*1.5,
        a:Math.random()*0.6+0.3,
      });
    }
  }
  initSnow();

  function playSound(type){
    try{ window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'SOUND',sound:type})); }catch(e){}
  }
  function vibrate(ms){ try{ if(navigator.vibrate) navigator.vibrate(ms); }catch(e){} }
  function postToRN(msg){ try{ window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }catch(e){} }

  function spawnObstacle(){
    const types = ['tree','rock','snowman','tree','rock'];
    const type = types[Math.floor(Math.random()*types.length)];
    const sizes = { tree:{r:18,hp:2}, rock:{r:14,hp:1}, snowman:{r:20,hp:3} };
    const sz = sizes[type];
    obstacles.push({
      x: 30 + Math.random()*(W-60), y: -40,
      vy: scrollSpeed + Math.random()*1,
      r: sz.r, type: type, hp: sz.hp, scale: 0, rot: 0,
    });
  }

  function spawnSnowflake(){
    snowflakes.push({
      x: 30 + Math.random()*(W-60), y: -20,
      vy: scrollSpeed + 0.5, scale: 0, pulse: Math.random()*Math.PI*2, r: 10, rot: 0, rotSpeed: 0.03,
    });
  }

  function spawnSnowPatch(){
    snowPatches.push({
      x: 20 + Math.random()*(W-80), y: -30,
      w: 40+Math.random()*40, vy: scrollSpeed, scale: 0,
    });
  }

  function startGame(){
    score=0; level=1; lives=3; combo=0; comboTimer=0; distance=0;
    obstacles=[]; snowflakes=[]; snowPatches=[]; particles=[]; floatTexts=[];
    ball.x = W/2; ball.targetX = W/2; ball.y = H*0.72;
    ball.r = ball.minR; ball.rotation = 0; ball.trail = []; ball.pulse = 0; ball.alive = true;
    scrollSpeed = 4;
    gameState = STATE.PLAYING;
    postToRN({type:'SCORE_UPDATE',score:score});
    postToRN({type:'LEVEL_UP',level:level});
    postToRN({type:'LIFE_UPDATE',lives:lives});
  }
  function endGame(){
    gameState = STATE.OVER;
    ball.alive = false;
    if(score>best){ best=score; postToRN({type:'BEST_UPDATE',best:best}); }
    postToRN({type:'GAME_OVER',score:score,best:best});
    vibrate(250);
  }
  window.__startGame = startGame;

  // Input: drag to steer
  function getPos(e){ const t=e.touches?e.touches[0]:e; return t.clientX; }
  canvas.addEventListener('touchstart', function(e){
    e.preventDefault();
    if(gameState!==STATE.PLAYING) return;
    ball.targetX = getPos(e);
  }, {passive:false});
  canvas.addEventListener('touchmove', function(e){
    e.preventDefault();
    if(gameState!==STATE.PLAYING) return;
    ball.targetX = getPos(e);
  }, {passive:false});
  canvas.addEventListener('mousemove', function(e){
    if(gameState!==STATE.PLAYING) return;
    ball.targetX = e.clientX;
  });

  function explode(x,y,color,count){
    for(let i=0;i<count;i++){
      const a=Math.random()*Math.PI*2, s=Math.random()*4+1;
      particles.push({x:x,y:y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:1,decay:0.02+Math.random()*0.02,r:Math.random()*3+1,color:color,gravity:0.15});
    }
  }
  function addFloatText(x,y,text,color){
    floatTexts.push({x:x,y:y,text:text,color:color,life:1,vy:-1.3,scale:0});
  }

  let lastSpawnObs = 0, lastSpawnFlake = 0, lastSpawnPatch = 0;

  function update(dt){
    // Snow particles
    for(let s of snowParticles){
      s.x += s.vx; s.y += s.vy;
      if(s.y > H){ s.y = -5; s.x = Math.random()*W; }
    }

    if(gameState === STATE.PLAYING){
      scrollSpeed = 4 + level*0.5 + distance*0.0003;
      distance += scrollSpeed;

      // Ball steering (bigger ball = slower turn)
      const turnSpeed = 0.15 * (1 - (ball.r - ball.minR) / (ball.maxR - ball.minR) * 0.5);
      const dx = ball.targetX - ball.x;
      ball.x += dx * turnSpeed;
      ball.x = Math.max(ball.r, Math.min(W - ball.r, ball.x));
      ball.rotation += scrollSpeed * 0.03;
      ball.pulse *= 0.9;

      // Trail
      ball.trail.push({x:ball.x, y:ball.y, life:1, r:ball.r});
      if(ball.trail.length > 8) ball.trail.shift();
      for(let t of ball.trail) t.life -= 0.12;

      // Combo timer
      if(combo > 0){ comboTimer -= dt; if(comboTimer<=0) combo=0; }

      // Score from distance + ball size
      const newScore = Math.floor(distance / 8) + Math.floor((ball.r - ball.minR) * 2);
      if(newScore > score){
        score = newScore;
        postToRN({type:'SCORE_UPDATE',score:score});
        const newLevel = Math.floor(score/150)+1;
        if(newLevel > level){
          level = newLevel;
          addFloatText(W/2, H*0.3, 'LEVEL '+level+'!', '#74B9FF');
          postToRN({type:'LEVEL_UP',level:level});
          vibrate(50);
        }
      }

      // Spawn
      const now = Date.now();
      if(now - lastSpawnObs > Math.max(600, 1200 - level*50)){
        lastSpawnObs = now; spawnObstacle();
      }
      if(now - lastSpawnFlake > 1500){ lastSpawnFlake = now; spawnSnowflake(); }
      if(now - lastSpawnPatch > 800){ lastSpawnPatch = now; spawnSnowPatch(); }

      // Snow patches (grow ball)
      for(let i=snowPatches.length-1;i>=0;i--){
        const p = snowPatches[i];
        p.scale = Math.min(1, p.scale + 0.08);
        p.y += p.vy;
        // Check overlap with ball
        if(p.y > ball.y - ball.r && p.y < ball.y + ball.r &&
           ball.x > p.x - p.w/2 && ball.x < p.x + p.w/2 && p.scale > 0.5){
          // Grow ball
          ball.r = Math.min(ball.maxR, ball.r + 0.8);
          ball.pulse = 1;
          explode(p.x, p.y, '#fff', 6);
          snowPatches.splice(i,1);
          continue;
        }
        if(p.y > H + 40) snowPatches.splice(i,1);
      }

      // Obstacles
      for(let i=obstacles.length-1;i>=0;i--){
        const o = obstacles[i];
        o.scale = Math.min(1, o.scale + 0.08);
        o.y += o.vy;
        // Collision
        const ddx = o.x - ball.x, ddy = o.y - ball.y;
        const dd = Math.sqrt(ddx*ddx+ddy*ddy);
        if(dd < o.r + ball.r * 0.85 && o.scale > 0.5){
          // Big ball can plow through weak obstacles
          if(ball.r > 35 && o.hp <= 1){
            explode(o.x, o.y, '#DFE6E9', 12);
            score += 5;
            postToRN({type:'SCORE_UPDATE',score:score});
            obstacles.splice(i,1);
            playSound('plow'); vibrate(10);
            continue;
          }
          // Hit!
          o.hp--;
          if(o.hp <= 0){
            explode(o.x, o.y, o.type==='tree'?'#27AE60':'#DFE6E9', 15);
            obstacles.splice(i,1);
          }
          // Shrink ball
          ball.r = Math.max(ball.minR, ball.r - 8);
          ball.pulse = 1;
          shakeTime = 0.3; shakeIntensity = 8;
          combo = 0;
          lives--;
          playSound('hit'); vibrate(100);
          postToRN({type:'LIFE_UPDATE',lives:lives});
          if(lives <= 0){ endGame(); return; }
          continue;
        }
        if(o.y > H + 40) obstacles.splice(i,1);
      }

      // Snowflakes
      for(let i=snowflakes.length-1;i>=0;i--){
        const s = snowflakes[i];
        s.scale = Math.min(1, s.scale + 0.08);
        s.y += s.vy; s.pulse += 0.1; s.rot += s.rotSpeed;
        const ddx = s.x - ball.x, ddy = s.y - ball.y;
        if(Math.sqrt(ddx*ddx+ddy*ddy) < s.r + ball.r && !s.collected){
          combo++; comboTimer = 2;
          const bonus = 15 + combo*3;
          score += bonus;
          explode(s.x, s.y, '#DFE6E9', 10);
          addFloatText(s.x, s.y, '+'+bonus+(combo>1?' x'+combo:''), '#DFE6E9');
          playSound('flake'); vibrate(15);
          postToRN({type:'SCORE_UPDATE',score:score});
          snowflakes.splice(i,1);
          continue;
        }
        if(s.y > H + 40) snowflakes.splice(i,1);
      }
    }

    // Particles
    for(let i=particles.length-1;i>=0;i--){
      const p=particles[i]; p.x+=p.vx; p.y+=p.vy; p.vy+=p.gravity||0.15; p.vx*=0.98;
      p.life-=p.decay; if(p.life<=0) particles.splice(i,1);
    }
    for(let i=floatTexts.length-1;i>=0;i--){
      const f=floatTexts[i]; f.y+=f.vy; f.life-=0.015; f.scale=Math.min(1,f.scale+0.15);
      if(f.life<=0) floatTexts.splice(i,1);
    }
    if(shakeTime>0){ shakeTime-=dt; shakeIntensity*=0.9; }
  }

  function roundRect(x,y,w,h,r){
    ctx.beginPath(); ctx.moveTo(x+r,y);
    ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
  }

  function drawSnowflake(cx, cy, r, rot){
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(rot);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap='round';
    for(let i=0;i<6;i++){
      const a = (Math.PI*2/6)*i;
      ctx.beginPath();
      ctx.moveTo(0,0); ctx.lineTo(Math.cos(a)*r, Math.sin(a)*r); ctx.stroke();
      // Small branches
      const bx = Math.cos(a)*r*0.6, by = Math.sin(a)*r*0.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a+0.5)*r*0.3, by + Math.sin(a+0.5)*r*0.3);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a-0.5)*r*0.3, by + Math.sin(a-0.5)*r*0.3);
      ctx.stroke();
    }
    ctx.restore();
  }

  function render(){
    ctx.save();
    if(shakeTime>0) ctx.translate((Math.random()-0.5)*shakeIntensity,(Math.random()-0.5)*shakeIntensity);

    // Background - snowy sky
    const grad = ctx.createLinearGradient(0,0,0,H);
    grad.addColorStop(0,'#74B9FF'); grad.addColorStop(0.3,'#A8D8EA'); grad.addColorStop(0.7,'#DFE6E9'); grad.addColorStop(1,'#fff');
    ctx.fillStyle = grad; ctx.fillRect(0,0,W,H);

    // Mountains (parallax)
    const my = H*0.3;
    ctx.fillStyle = 'rgba(180,200,220,0.6)';
    for(let i=0;i<5;i++){
      const mx = (i*W/2.5 - (distance*0.05)%(W/2.5));
      ctx.beginPath();
      ctx.moveTo(mx, H*0.5);
      ctx.lineTo(mx + 80, my);
      ctx.lineTo(mx + 160, H*0.5);
      ctx.closePath(); ctx.fill();
    }
    // Snow caps on mountains
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for(let i=0;i<5;i++){
      const mx = (i*W/2.5 - (distance*0.05)%(W/2.5));
      ctx.beginPath();
      ctx.moveTo(mx + 60, H*0.35);
      ctx.lineTo(mx + 80, my);
      ctx.lineTo(mx + 100, H*0.35);
      ctx.closePath(); ctx.fill();
    }

    // Snow ground (bottom portion)
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, H*0.55, W, H*0.45);

    // Snow particles
    for(let s of snowParticles){
      ctx.globalAlpha = s.a; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI*2); ctx.fill();
    }
    ctx.globalAlpha=1;

    if(gameState === STATE.PLAYING || gameState === STATE.OVER){
      // Snow patches
      for(let p of snowPatches){
        if(p.scale <= 0) continue;
        ctx.save();
        ctx.translate(p.x, p.y); ctx.scale(p.scale, p.scale);
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.beginPath(); ctx.ellipse(0, 0, p.w/2, 8, 0, 0, Math.PI*2); ctx.fill();
        ctx.strokeStyle = 'rgba(116,185,255,0.3)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(0, 0, p.w/2, 8, 0, 0, Math.PI*2); ctx.stroke();
        ctx.restore();
      }

      // Obstacles
      for(let o of obstacles){
        if(o.scale <= 0) continue;
        ctx.save();
        ctx.translate(o.x, o.y); ctx.scale(o.scale, o.scale);
        if(o.type === 'tree'){
          // Trunk
          ctx.fillStyle = '#6D4C41';
          ctx.fillRect(-4, 0, 8, 16);
          // Leaves (triangle layers)
          ctx.fillStyle = '#27AE60';
          for(let l=0;l<3;l++){
            const ly = -l*12;
            const lw = 20 - l*4;
            ctx.beginPath();
            ctx.moveTo(0, ly - 14);
            ctx.lineTo(-lw, ly);
            ctx.lineTo(lw, ly);
            ctx.closePath(); ctx.fill();
          }
          // Snow on top
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.arc(0, -14, 4, 0, Math.PI*2); ctx.fill();
        } else if(o.type === 'rock'){
          ctx.fillStyle = '#636E72';
          ctx.beginPath();
          ctx.moveTo(-o.r, 0); ctx.lineTo(-o.r*0.5, -o.r);
          ctx.lineTo(o.r*0.5, -o.r*0.8); ctx.lineTo(o.r, 0);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.4)';
          ctx.beginPath(); ctx.ellipse(0, -o.r*0.5, o.r*0.6, o.r*0.3, 0, 0, Math.PI*2); ctx.fill();
        } else if(o.type === 'snowman'){
          // Three circles
          ctx.fillStyle = '#fff'; ctx.strokeStyle = '#B2BEC3'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(0, 8, 8, 0, Math.PI*2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -4, 6, 0, Math.PI*2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -14, 5, 0, Math.PI*2); ctx.fill(); ctx.stroke();
          // Eyes
          ctx.fillStyle = '#2D3436';
          ctx.beginPath(); ctx.arc(-1.5, -15, 1, 0, Math.PI*2); ctx.fill();
          ctx.beginPath(); ctx.arc(1.5, -15, 1, 0, Math.PI*2); ctx.fill();
          // Carrot nose
          ctx.fillStyle = '#E17055';
          ctx.beginPath(); ctx.moveTo(0,-14); ctx.lineTo(3,-13); ctx.lineTo(0,-12); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }

      // Snowflakes (collectible)
      for(let s of snowflakes){
        if(s.collected) continue;
        ctx.save();
        ctx.translate(s.x, s.y); ctx.scale(s.scale, s.scale);
        const ps = Math.sin(s.pulse)*0.15+1;
        const gl = ctx.createRadialGradient(0,0,0,0,0,s.r*2*ps);
        gl.addColorStop(0,'rgba(255,255,255,0.5)'); gl.addColorStop(1,'rgba(255,255,255,0)');
        ctx.fillStyle=gl; ctx.beginPath(); ctx.arc(0,0,s.r*2*ps,0,Math.PI*2); ctx.fill();
        drawSnowflake(0, 0, s.r*ps, s.rot);
        ctx.restore();
      }

      // Ball trail
      for(let i=0;i<ball.trail.length;i++){
        const t=ball.trail[i]; if(t.life<=0) continue;
        ctx.globalAlpha = t.life*0.3;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r*t.life*0.8, 0, Math.PI*2); ctx.fill();
      }
      ctx.globalAlpha=1;

      // Snowball
      if(ball.alive){
        const br = ball.r * (1 + ball.pulse*0.1);
        // Shadow
        ctx.fillStyle = 'rgba(0,0,50,0.15)';
        ctx.beginPath(); ctx.ellipse(ball.x, ball.y + br*0.8, br*0.9, br*0.3, 0, 0, Math.PI*2); ctx.fill();
        // Ball body
        ctx.save();
        ctx.translate(ball.x, ball.y);
        ctx.rotate(ball.rotation);
        const bg = ctx.createRadialGradient(-br*0.3, -br*0.3, 0, 0, 0, br);
        bg.addColorStop(0, '#fff'); bg.addColorStop(0.7, '#DFE6E9'); bg.addColorStop(1, '#B2BEC3');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(0, 0, br, 0, Math.PI*2); ctx.fill();
        // Texture dots (rotating)
        ctx.fillStyle = 'rgba(116,185,255,0.2)';
        for(let i=0;i<5;i++){
          const a = (Math.PI*2/5)*i;
          ctx.beginPath(); ctx.arc(Math.cos(a)*br*0.5, Math.sin(a)*br*0.5, 2, 0, Math.PI*2); ctx.fill();
        }
        ctx.restore();
        // Highlight
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.arc(ball.x - br*0.3, ball.y - br*0.3, br*0.2, 0, Math.PI*2); ctx.fill();
      }

      // Particles
      for(let p of particles){ ctx.globalAlpha=p.life; ctx.fillStyle=p.color; ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill(); }
      ctx.globalAlpha=1;

      // Float texts
      for(let f of floatTexts){
        ctx.globalAlpha=f.life;
        ctx.save(); ctx.translate(f.x,f.y); ctx.scale(f.scale,f.scale);
        ctx.fillStyle=f.color; ctx.font='bold 18px -apple-system,sans-serif'; ctx.textAlign='center';
        ctx.fillText(f.text,0,0); ctx.restore();
      }
      ctx.globalAlpha=1;

      // Size indicator
      ctx.fillStyle='rgba(45,52,64,0.5)'; ctx.font='bold 12px -apple-system,sans-serif'; ctx.textAlign='center';
      const sizePct = Math.floor((ball.r - ball.minR) / (ball.maxR - ball.minR) * 100);
      ctx.fillText('SIZE '+sizePct+'%', W/2, H-20);

      drawHUD();
    }
    if(gameState === STATE.START) drawStartScreen();
    if(gameState === STATE.OVER) drawGameOverScreen();

    ctx.restore();
  }

  function drawHUD(){
    const barGrad=ctx.createLinearGradient(0,0,0,80);
    barGrad.addColorStop(0,'rgba(0,0,0,0.3)'); barGrad.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=barGrad; ctx.fillRect(0,0,W,80);
    ctx.fillStyle='#2D3436'; ctx.font='bold 14px -apple-system,sans-serif'; ctx.textAlign='left';
    ctx.fillText('SCORE',20,28);
    ctx.font='bold 28px -apple-system,sans-serif'; ctx.fillText(score.toString(),20,58);
    ctx.textAlign='center'; ctx.fillStyle='#0984E3'; ctx.font='bold 14px -apple-system,sans-serif';
    ctx.fillText('LEVEL',W/2,28); ctx.font='bold 28px -apple-system,sans-serif'; ctx.fillText(level.toString(),W/2,58);
    // Lives
    ctx.textAlign='right';
    ctx.font='bold 14px -apple-system,sans-serif'; ctx.fillStyle='rgba(45,52,64,0.6)';
    ctx.fillText('LIVES', W-20, 28);
    for(let i=0;i<3;i++){
      const hx = W - 20 - i*24;
      ctx.fillStyle = i < lives ? '#E84393' : 'rgba(45,52,64,0.15)';
      drawHeart(hx, 50, 8);
    }
    if(combo>1){
      ctx.textAlign='left'; ctx.fillStyle='#0984E3'; ctx.font='bold 13px -apple-system,sans-serif';
      ctx.fillText('COMBO x'+combo, 20, 78);
    }
  }

  function drawHeart(cx, cy, s){
    ctx.beginPath();
    ctx.moveTo(cx, cy + s*0.3);
    ctx.bezierCurveTo(cx, cy, cx - s, cy, cx - s, cy - s*0.3);
    ctx.bezierCurveTo(cx - s, cy - s*0.8, cx, cy - s*0.8, cx, cy - s*0.4);
    ctx.bezierCurveTo(cx, cy - s*0.8, cx + s, cy - s*0.8, cx + s, cy - s*0.3);
    ctx.bezierCurveTo(cx + s, cy, cx, cy, cx, cy + s*0.3);
    ctx.fill();
  }

  function drawStartScreen(){
    ctx.fillStyle='rgba(26,42,58,0.5)'; ctx.fillRect(0,0,W,H);
    ctx.textAlign='center'; ctx.fillStyle='#2D3436';
    ctx.font='bold 46px -apple-system,sans-serif';
    ctx.fillText('SNOWBALL',W/2,H/2-80);
    ctx.fillStyle='#0984E3'; ctx.fillText('ROLL',W/2,H/2-25);
    ctx.fillStyle='#0984E3'; ctx.font='bold 20px -apple-system,sans-serif';
    ctx.fillText('BEST  '+best,W/2,H/2+25);
    ctx.fillStyle='rgba(45,52,64,0.6)'; ctx.font='16px -apple-system,sans-serif';
    ctx.fillText('Drag to steer the snowball.',W/2,H/2+85);
    ctx.fillText('Roll over snow to grow, dodge trees!',W/2,H/2+110);
  }

  function drawGameOverScreen(){
    ctx.fillStyle='rgba(26,42,58,0.6)'; ctx.fillRect(0,0,W,H);
    ctx.textAlign='center'; ctx.fillStyle='#E84393';
    ctx.font='bold 44px -apple-system,sans-serif'; ctx.fillText('GAME OVER',W/2,H/2-60);
    ctx.fillStyle='#2D3436'; ctx.font='bold 20px -apple-system,sans-serif';
    ctx.fillText('SCORE  '+score,W/2,H/2);
    ctx.fillStyle='#0984E3'; ctx.fillText('BEST  '+best,W/2,H/2+30);
    ctx.fillStyle='rgba(45,52,64,0.6)'; ctx.font='16px -apple-system,sans-serif';
    ctx.fillText('Tap PLAY AGAIN to retry',W/2,H/2+80);
  }

  function loop(ts){
    if(!lastFrame) lastFrame=ts;
    const dt=Math.min(0.05,(ts-lastFrame)/1000); lastFrame=ts;
    update(dt); render();
    rafId=requestAnimationFrame(loop);
  }
  rafId=requestAnimationFrame(loop);
  window.addEventListener('beforeunload',function(){ if(rafId) cancelAnimationFrame(rafId); });
  window.addEventListener('error',function(e){
    try{ window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'ERROR',message:e.message,filename:e.filename,lineno:e.lineno})); }catch(err){}
  });
  try{ window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({type:'READY'})); }catch(e){}
})();
</script>
</body>
</html>
`;

// ============================================================
// React Native Component
// ============================================================

const SnowballRollGame: React.FC = () => {
  const [phase, setPhase] = useState<GamePhase>('start');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [level, setLevel] = useState(1);
  const [lives, setLives] = useState(3);
  const [startBtnScale, setStartBtnScale] = useState(1);
  const [restartBtnScale, setRestartBtnScale] = useState(1);
  const [fadeIn, setFadeIn] = useState(0);
  const webViewRef = useRef<WebView>(null);

  useEffect(() => {
    setFadeIn(1);
  }, []);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const data: any = JSON.parse(event.nativeEvent.data);
      switch (data.type) {
        case 'SCORE_UPDATE':
          if (data.score !== undefined) setScore(data.score);
          break;
        case 'LEVEL_UP':
          if (data.level !== undefined) setLevel(data.level);
          break;
        case 'LIFE_UPDATE':
          if (data.lives !== undefined) setLives(data.lives);
          break;
        case 'BEST_UPDATE':
          if (data.best !== undefined) setBest(data.best);
          break;
        case 'GAME_OVER':
          if (data.score !== undefined) setScore(data.score);
          if (data.best !== undefined) setBest(data.best);
          setPhase('over');
          break;
        case 'READY':
          console.log('[WebView] Game JS initialized successfully');
          break;
        case 'ERROR':
          console.warn('[WebView] JS Error:', data.message, 'at', data.filename, data.lineno);
          break;
      }
    } catch (e) {}
  }, []);

  const handleStart = useCallback(() => {
    setStartBtnScale(0.92);
    setTimeout(() => setStartBtnScale(1), 120);
    setScore(0); setLevel(1); setLives(3); setPhase('playing');
    setTimeout(() => {
      webViewRef.current?.injectJavaScript('window.__startGame && window.__startGame();');
    }, 100);
  }, []);

  const handleRestart = useCallback(() => {
    setRestartBtnScale(0.92);
    setTimeout(() => setRestartBtnScale(1), 120);
    setScore(0); setLevel(1); setLives(3); setPhase('playing');
    setTimeout(() => {
      webViewRef.current?.injectJavaScript('window.__startGame && window.__startGame();');
    }, 100);
  }, []);

  const html = getGameHTML(best);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.gameContainer}>
        <WebView
          ref={webViewRef}
          source={{ html }}
          style={styles.webview}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          originWhitelist={['*']}
          onMessage={handleMessage}
          allowsInlineMediaPlayback={true}
          mediaPlaybackRequiresUserAction={false}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
        />

        {phase === 'start' && (
          <View style={[styles.overlay, { opacity: fadeIn }]} pointerEvents="none">
            <View style={styles.logoContainer}>
              <Text style={styles.logoTitle}>SNOWBALL</Text>
              <Text style={[styles.logoTitle, { color: PRIMARY_COLOR }]}>ROLL</Text>
              <Text style={styles.bestScoreText}>BEST  {best}</Text>
            </View>
            <View style={styles.startHint}>
              <Text style={styles.hintText}>Drag to steer the snowball.</Text>
              <Text style={styles.hintText}>Roll over snow to grow, dodge trees!</Text>
            </View>
          </View>
        )}

        {phase === 'start' && (
          <View style={styles.startButtonContainer}>
            <TouchableOpacity
              onPress={handleStart}
              activeOpacity={0.85}
              style={[styles.btn, { backgroundColor: PRIMARY_COLOR, transform: [{ scale: startBtnScale }], shadowColor: PRIMARY_COLOR }]}
            >
              <Text style={styles.btnText}>START GAME</Text>
            </TouchableOpacity>
          </View>
        )}

        {phase === 'playing' && (
          <View style={styles.playingHud} pointerEvents="none">
            <View style={styles.hudScoreBox}>
              <Text style={styles.hudLabel}>SCORE</Text>
              <Text style={styles.hudValue}>{score}</Text>
            </View>
            <View style={styles.hudLevelBox}>
              <Text style={[styles.hudLabel, { color: PRIMARY_COLOR }]}>LEVEL</Text>
              <Text style={styles.hudValue}>{level}</Text>
            </View>
            <View style={styles.hudLivesBox}>
              <Text style={styles.hudLabel}>LIVES</Text>
              <View style={styles.heartsRow}>
                {[0, 1, 2].map((i) => (
                  <View
                    key={i}
                    style={[styles.heart, { backgroundColor: i < lives ? '#E84393' : 'rgba(255,255,255,0.3)' }]}
                  />
                ))}
              </View>
            </View>
          </View>
        )}

        {phase === 'over' && (
          <View style={styles.overlay}>
            <View style={styles.gameOverCard}>
              <Text style={[styles.gameOverTitle, { color: '#E84393' }]}>GAME OVER</Text>
              <View style={styles.scoreRow}>
                <View style={styles.scoreBox}>
                  <Text style={styles.scoreBoxLabel}>SCORE</Text>
                  <Text style={styles.scoreBoxValue}>{score}</Text>
                </View>
                <View style={styles.scoreBox}>
                  <Text style={styles.scoreBoxLabel}>BEST</Text>
                  <Text style={[styles.scoreBoxValue, { color: PRIMARY_COLOR }]}>{best}</Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={handleRestart}
                activeOpacity={0.85}
                style={[styles.btn, { backgroundColor: PRIMARY_COLOR, transform: [{ scale: restartBtnScale }], shadowColor: PRIMARY_COLOR, width: '100%' }]}
              >
                <Text style={styles.btnText}>PLAY AGAIN</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

// ============================================================
// Styles
// ============================================================

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BACKGROUND_DARK } as ViewStyle,
  gameContainer: { flex: 1, position: 'relative' } as ViewStyle,
  webview: { flex: 1, backgroundColor: 'transparent' } as ViewStyle,
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
  logoContainer: { alignItems: 'center', marginBottom: 40 } as ViewStyle,
  logoTitle: { fontSize: 46, fontWeight: '800', color: '#2D3436', letterSpacing: 2, textShadowColor: 'rgba(255,255,255,0.5)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 8 } as TextStyle,
  bestScoreText: { fontSize: 22, fontWeight: '700', color: PRIMARY_COLOR, marginTop: 16 } as TextStyle,
  startHint: { alignItems: 'center', marginTop: 20 } as ViewStyle,
  hintText: { fontSize: 15, color: 'rgba(45,52,64,0.6)', marginTop: 4 } as TextStyle,
  startButtonContainer: { position: 'absolute', bottom: 100, left: 0, right: 0, alignItems: 'center' } as ViewStyle,
  playingHud: { position: 'absolute', top: Platform.OS === 'ios' ? 60 : 40, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: 20 } as ViewStyle,
  hudScoreBox: { alignItems: 'flex-start' } as ViewStyle,
  hudLevelBox: { alignItems: 'center' } as ViewStyle,
  hudLivesBox: { alignItems: 'flex-end' } as ViewStyle,
  hudLabel: { fontSize: 12, fontWeight: '700', color: 'rgba(45,52,64,0.6)', letterSpacing: 1.5, marginBottom: 4 } as TextStyle,
  hudValue: { fontSize: 28, fontWeight: '800', color: '#2D3436' } as TextStyle,
  heartsRow: { flexDirection: 'row', gap: 4 } as ViewStyle,
  heart: { width: 16, height: 16, borderRadius: 8 } as ViewStyle,
  gameOverCard: { backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 28, paddingVertical: 40, paddingHorizontal: 36, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(0,0,0,0.05)', shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.3, shadowRadius: 30, elevation: 10, width: '85%', maxWidth: 340 } as ViewStyle,
  gameOverTitle: { fontSize: 38, fontWeight: '800', marginBottom: 28, letterSpacing: 1 } as TextStyle,
  scoreRow: { flexDirection: 'row', justifyContent: 'space-around', width: '100%', marginBottom: 32 } as ViewStyle,
  scoreBox: { alignItems: 'center' } as ViewStyle,
  scoreBoxLabel: { fontSize: 13, fontWeight: '700', color: 'rgba(45,52,64,0.5)', letterSpacing: 1.5, marginBottom: 6 } as TextStyle,
  scoreBoxValue: { fontSize: 32, fontWeight: '800', color: '#2D3436' } as TextStyle,
  btn: { paddingVertical: 16, paddingHorizontal: 48, borderRadius: 20, alignItems: 'center', justifyContent: 'center', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 } as ViewStyle,
  btnText: { color: '#fff', fontSize: 18, fontWeight: '800', letterSpacing: 1.5 } as TextStyle,
});

export default SnowballRollGame;
