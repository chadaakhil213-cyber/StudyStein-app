export function pendulumAngularAcceleration(thetaRadians: number, gravity: number, lengthM: number): number {
  if (![thetaRadians, gravity, lengthM].every(Number.isFinite) || gravity <= 0 || lengthM <= 0) {
    throw new RangeError('Pendulum inputs must be finite, with positive gravity and length.');
  }
  return -(gravity / lengthM) * Math.sin(thetaRadians);
}

export function projectileAcceleration(vx: number, vy: number, gravity: number, dragCoefficient = 0): { x: number; y: number } {
  if (![vx, vy, gravity, dragCoefficient].every(Number.isFinite) || gravity <= 0 || dragCoefficient < 0) {
    throw new RangeError('Projectile inputs must be finite, with positive gravity and non-negative drag.');
  }
  const speed = Math.hypot(vx, vy);
  return {
    x: -dragCoefficient * speed * vx,
    y: -gravity - dragCoefficient * speed * vy,
  };
}

export function vacuumProjectileMetrics(speedMps: number, launchAngleRadians: number, gravity: number): { flightTimeS: number; rangeM: number } {
  if (![speedMps, launchAngleRadians, gravity].every(Number.isFinite) || speedMps < 0 || gravity <= 0) {
    throw new RangeError('Projectile speed and angle must be finite, and gravity must be positive.');
  }
  const flightTimeS = (2 * speedMps * Math.sin(launchAngleRadians)) / gravity;
  return { flightTimeS, rangeM: speedMps * Math.cos(launchAngleRadians) * flightTimeS };
}

export function centralGravityAcceleration(x: number, y: number, gravitationalParameter: number, minimumRadius = 0): { x: number; y: number } {
  if (![x, y, gravitationalParameter, minimumRadius].every(Number.isFinite) || gravitationalParameter <= 0 || minimumRadius < 0 || Math.hypot(x, y) === 0) {
    throw new RangeError('Orbit inputs must be finite, with positive GM and non-zero radius.');
  }
  const radius = Math.max(minimumRadius, Math.hypot(x, y));
  const scale = -gravitationalParameter / (radius * radius * radius);
  return { x: scale * x, y: scale * y };
}
