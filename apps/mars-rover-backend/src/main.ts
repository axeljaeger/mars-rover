import { Logger, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app/app.module';

const GLOBAL_PREFIX = 'api';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.enableShutdownHooks();

  // Validates every parameter that declares a `{ schema }` (zod, via Standard Schema).
  app.useGlobalPipes(new StandardSchemaValidationPipe());

  const config = new DocumentBuilder()
    .setTitle('Mars Rover API')
    .setDescription('Documentation for the Mars Rover API')
    .setVersion('1.0')
    .build();
  SwaggerModule.setup(`${GLOBAL_PREFIX}/docs`, app, () => SwaggerModule.createDocument(app, config), {
    // Raw OpenAPI JSON, consumed by `pnpm generate:api`.
    jsonDocumentUrl: 'docs-json',
  });

  const port = Number(process.env.PORT_BACKEND ?? process.env.PORT ?? 3001);
  await app.listen(port);
  Logger.log(`Application is running on: http://localhost:${port}/${GLOBAL_PREFIX}`);
}

void bootstrap();
