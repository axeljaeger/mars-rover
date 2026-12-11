import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { HttpAccessInterceptor } from './logging/http-access.interceptor';
import { StaticObjectsModule } from './static-objects/static-objects.module';

@Module({
  imports: [
    MongooseModule.forRoot(process.env.MONGO_URL ?? 'mongodb://localhost:27017/mars-rover'),
    StaticObjectsModule,
  ],
  providers: [{ provide: APP_INTERCEPTOR, useClass: HttpAccessInterceptor }],
})
export class AppModule {}
