import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { installJsonSafeSerialization } from './common/serialization/json-safe';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { WsAdapter } from '@nestjs/platform-ws';

async function bootstrap() {
  installJsonSafeSerialization();
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  app.useWebSocketAdapter(new WsAdapter(app));
  const config = app.get(ConfigService);
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: (config.get('CORS_ORIGINS') ?? '').split(',').filter(Boolean), credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  const swagger = new DocumentBuilder().setTitle('MTC Global API').setDescription('Tenant-aware trade management API').setVersion('1.0').addBearerAuth().build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger));
  const host = config.get<string>('HOST') ?? (config.get<string>('NODE_ENV') === 'production' ? '0.0.0.0' : '127.0.0.1');
  await app.listen(config.get<number>('PORT') ?? 3000, host);
}
bootstrap();
