import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

// Moldura do app: cabeçalho com a marca, conteúdo em coluna única e rodapé.
// HTML simples em vez do nz-layout, que traria menu, CDK e ícones para o bundle inicial.
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  templateUrl: './app.html',
  styleUrl: './app.less',
})
export class App {}
