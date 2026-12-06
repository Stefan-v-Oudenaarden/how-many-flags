import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root',
})
export class AvatarService {
  public Avatars: Map<string, { url: string; colour: string }> = new Map([
    ['Hannah', { url: 'avatars/hannah.webp', colour: '#E6B3F0' }],
    ['Rose', { url: 'avatars/rose.webp', colour: '#9B59B6' }],
    ['Wednesday', { url: 'avatars/wednesday.webp', colour: '#2E5C8A' }],
    ['Shaun', { url: 'avatars/shaun.webp', colour: '#F4E87C' }],
    ['Alice', { url: 'avatars/alice.webp', colour: '#E8A5A5' }],
    ['MoonWolf', { url: 'avatars/moonwolf.webp', colour: '#4A9B7F' }],
    ['CJ', { url: 'avatars/cj.webp', colour: '#8FB3D5' }],
    ['Morrigan', { url: 'avatars/morrigan.webp', colour: '#7EC8C3' }],
    ['Ben', { url: 'avatars/ben.webp', colour: '#2C2C2C' }],
    ['Pidgeons', { url: 'avatars/pidgeons.webp', colour: '#2C2C2C' }],
  ]);

  public getAvatarForPlayerName(name: string): string {
    const player = this.Avatars.get(name);

    if (player) {
      return player.url;
    }

    return '';
  }
}
