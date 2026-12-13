const { createApp } = require('./app');

const { app, config, state } = createApp();

const server = app.listen(config.port, () => {
  console.log(
    JSON.stringify({
      event: 'server_started',
      port: config.port,
      version: config.appVersion,
      gitSha: config.gitSha,
      environmentSlot: config.environmentSlot,
      timestamp: new Date().toISOString()
    })
  );
});

function initiateGracefulShutdown(signal) {
  if (state.isDraining) {
    return;
  }
  // Mark /health as 503 draining immediately so ALB stops routing new requests
  state.isDraining = true;
  console.log(
    JSON.stringify({
      event: 'shutdown_initiated',
      signal,
      timestamp: new Date().toISOString()
    })
  );

  server.close((err) => {
    if (err) {
      console.error('Error during HTTP server shutdown:', err);
      process.exit(1);
    }
    process.exit(0);
  });

  // Safety timeout if keep-alive connections remain open past ALB drain window
  setTimeout(() => {
    console.warn('Force exiting after shutdown drain timeout');
    process.exit(0);
  }, 10000).unref();
}

process.on('SIGTERM', () => initiateGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => initiateGracefulShutdown('SIGINT'));
