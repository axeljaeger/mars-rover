/**
 * This is not a production server yet!
 * This is only a minimal backend to get started.
 */

import { Logger, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);

  const config = new DocumentBuilder()
    .setTitle('Mars Rover API')
    .setDescription('Documentation for the Mars Rover API')
    .setVersion('1.0')
    // optional:
    // .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: { 
      persistAuthorization: true
     }
  });

  app.use('/docs-json', (req, res) => res.json(document));

  const port = process.env.PORT_BACKEND || process.env.PORT || (process.env.CMUX_PORT ? Number(process.env.CMUX_PORT) + 1 : 3001);

  // Validates every parameter that declares a `{ schema }` (zod, via Standard Schema).
  app.useGlobalPipes(new StandardSchemaValidationPipe());

  await app.listen(port);
  Logger.log(
    `🚀 Application is running on: http://localhost:${port}/${globalPrefix}`
  );
}

bootstrap();
