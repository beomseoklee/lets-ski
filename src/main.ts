import './styles.css'

const title = document.createElement('h1')
title.textContent = document.title
document.querySelector('#app')?.append(title)
